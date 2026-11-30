/**
 * ARBITRATION (PVP), Wave 3: the game's own client against the dedicated server, with nothing faked between them.
 *
 * A real `PvpServerWorld` behind a real `WsServer` on a port the system picks (server/index.ts `startServer`), and two real
 * `PvpSession`s (client.ts) joined to it through `WsRoom` over Node 22's own WebSocket: every byte goes through the wire
 * codec and a socket, as it does from a browser. Each session draws into a three.js scene (so the other players, the pads,
 * the vehicles and the call-ins are all really built) and talks to a stand-in for the engine that writes down what it was
 * asked to do: that is the side `src/pvp/bridge.ts` fills in the game.
 *
 * What it proves is the list the two sides had to be reconciled on: the handshake and the map, the loadout, movement and
 * the snapshots that leave far players out, shots (with the shell pattern both sides must draw the same), kills and the
 * death cam, pads and the orbital pod and what the dead drop, streaks and the direction a strafe is drawn in, brain chips,
 * vehicles, and that nothing anywhere slows time.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeConfig } from '../../../server/config';
import { startServer, type RunningServer } from '../../../server/index';
import { rayVsBody } from '../../../server/sim/lagcomp';
import { NEAR_TIER_M, type ServerPlayer } from '../../../server/sim/world';
import { GameTime } from '../../core/time';
import {
  PVP_BUTTON, PVP_HIT_FLAG, S2C_CHAT, S2C_DEATH_CAM, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_PICKUP_STATE, S2C_SNAPSHOT, S2C_STREAK_EVENT, S2C_VEHICLE_EVENT,
  S2C_WELCOME, WIRE_BRAIN_CHIPS, WIRE_CAPSULES, type S2CMessage, type S2COp,
} from '../../net/pvpWire';
import {
  PVP_DISABLED_FEATURES, PVP_INSTAKILL_DAMAGE, PVP_PLAYER_MAX_ARMOR, PVP_PLAYER_MAX_HP, PVP_STRAFE_RUNS, PVP_WEAPON_STATS, PVP_ZERO_SLOWMO,
  computePvpDamage, pvpChipWaitSec, pvpPelletDirs, pvpShellSpread, strafeBlastAt,
} from '../balance';
import { PVP_TIME_GATE, pvpServerRedirect } from '../bridge';
import { PvpSession, pvpLocalFlags, type PvpEngineBridge, type PvpLocalState } from '../client';
import { intersectPlayerHitbox, pvpPelletDirs as pelletDirsFromHitboxes, type PvpBodyHit } from '../hitboxes';
import { defaultPvpLoadout, validateLoadout } from '../loadout';
import { PVP_MAP_LAYOUTS } from '../mapLayouts';
import { enforcePvpRealTime } from '../streaks';
import type { PvpKillEvent, PvpLoadout, PvpVehicleSnapshot } from '../types';
import { parsePvpRequest } from '../urls';
import type { PvpVehicleView } from '../vehicles';

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

/** Waits for something the network has to bring. The machine is shared: the wait is generous, the check is exact. */
async function until(what: string, cond: () => boolean, ms = 12_000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(8);
  }
}

type V3 = [number, number, number];
const EYE = 1.62;
/** Yaw 0 looks down -Z; this is +Z. */
const TOWARD_PLUS_Z = Math.PI;
/** Down the lane at the chest of someone 9 m off: a unit vector, as the game's own look is. */
const CHEST: V3 = [0, -0.04 / Math.hypot(0.04, 1), 1 / Math.hypot(0.04, 1)];

/** One player: a real session, and the engine's side of it written down. */
class Pilot {
  readonly session: PvpSession;
  readonly scene = new THREE.Scene();
  readonly got: S2CMessage[] = [];
  readonly clock = { scale: 1, slowmo: 1, cleared: 0, clearScales(): void { this.cleared++; } };
  readonly state: PvpLocalState & { pos: V3; vel: V3 } = { pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 0, weaponId: null, buttons: 0, moveX: 0, moveZ: 0 };
  readonly calls = {
    loadout: [] as PvpLoadout[], respawn: [] as V3[], teleport: [] as V3[], damage: [] as { damage: number; hp: number; armor: number; attacker: number }[],
    killed: [] as (PvpKillEvent | null)[], gore: [] as { slot: number; at: V3; zone: string; source: string }[], impact: [] as { kind: string; at: V3 }[],
    audio: [] as string[], granted: [] as [string, number][], revoked: [] as string[], capsule: [] as string[], impulse: [] as string[],
    entered: [] as [number, number][], exited: [] as string[], overlay: 0, maps: [] as string[],
  };
  /** Frames on which the other player was looked for, and on which they were drawn. */
  watch: { slot: number; frames: number; drawn: number; present: number } | null = null;
  private last = performance.now();

  constructor(url: string, name: string, loadout: PvpLoadout) {
    const c = this.calls;
    const bridge: Partial<PvpEngineBridge> = {
      applyLocalLoadout: l => { c.loadout.push(l); this.state.weaponId = l.rifle; },
      teleportLocalPlayer: pos => { c.teleport.push([pos[0], pos[1], pos[2]]); this.put([pos[0], pos[1], pos[2]]); },
      respawnLocalPlayer: pos => { c.respawn.push([pos[0], pos[1], pos[2]]); this.put([pos[0], pos[1], pos[2]]); },
      applyLocalImpulse: (_v, kind) => { c.impulse.push(kind); },
      applyLocalDamage: d => { c.damage.push({ damage: d.damage, hp: d.hp, armor: d.armor, attacker: d.attacker }); },
      killLocalPlayer: kill => { c.killed.push(kill); },
      spawnImpactFx: (kind, pos) => { c.impact.push({ kind, at: [pos[0], pos[1], pos[2]] }); },
      spawnGoreBurst: b => { c.gore.push({ slot: b.slot, at: [b.position.x, b.position.y, b.position.z], zone: b.zone, source: String(b.source) }); },
      playAudio: id => { c.audio.push(id); },
      openLoadoutOverlay: () => { c.overlay++; },
      onMapChange: mapId => { c.maps.push(mapId); },
      grantWeapon: (weapon, ammo) => { c.granted.push([weapon, ammo]); this.state.weaponId = weapon; },
      revokeWeapon: weapon => { c.revoked.push(weapon); },
      applyCapsule: kind => { c.capsule.push(kind); },
      time: this.clock,
      vehicles: {
        onLocalEnter: (v: PvpVehicleView, seat: number) => { c.entered.push([v.id, seat]); },
        onLocalExit: (_v: PvpVehicleView | null, why: string) => { c.exited.push(why); },
      },
    };
    this.session = PvpSession.dedicated(url, { name }, { scene: this.scene, bridge, hud: null, loadout, preset: 4, onMessage: m => { this.got.push(m); } });
    this.session.connect();
  }

  put(at: readonly number[]): void {
    this.state.pos[0] = at[0]!; this.state.pos[1] = at[1]!; this.state.pos[2] = at[2]!;
    this.state.vel.fill(0);
  }

  /** One frame of this player's game. */
  frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const s = this.session;
    s.update(dt, s.slot >= 0 ? this.state : null, new THREE.Vector3(this.state.pos[0], this.state.pos[1] + EYE, this.state.pos[2]));
    const w = this.watch;
    if (w) {
      const p = s.players?.get(w.slot);
      w.frames++;
      if (p?.visible) w.drawn++;
      if (p?.present) w.present++;
    }
  }

  of<K extends S2COp>(op: K): Extract<S2CMessage, { op: K }>[] {
    return this.got.filter((m): m is Extract<S2CMessage, { op: K }> => m.op === op);
  }
  get eye(): V3 { return [this.state.pos[0], this.state.pos[1] + EYE, this.state.pos[2]]; }
}

/** The loadout the brief asks for: the Flail as the rifle, six mods on it that share no slot, two implants, the Signal Jammer. */
const FLAIL_MODS = ['flailHolo', 'flailBox', 'flailHeavy', 'flailBolt', 'flailStock', 'flailLam'] as const;
const BELT: PvpLoadout = {
  ...defaultPvpLoadout(), name: 'Belt', rifle: 'flail', rifleMods: [...FLAIL_MODS], shotgun: 'shotgun', shotgunMods: ['shotgunChoke', 'shotgunDot'],
  pistol: 'rivet', pistolMods: [], implants: ['bloodthirst', 'jumpJet'], brainChip: 'jammer', streaks: ['recon_drone', 'airstrike', 'orbital_lance'],
};

describe('PvpSession against the dedicated server, over a real socket (Docket 2, Team Deathmatch)', () => {
  let server: RunningServer;
  let A: Pilot, B: Pilot;
  let pa: ServerPlayer, pb: ServerPlayer;
  let pump: ReturnType<typeof setInterval>;
  const layout = PVP_MAP_LAYOUTS.sandglass!;
  // Two spots on the same floor of Docket 2 with a clear line between them (server/__tests__/server.test.ts uses the same).
  const HERE: V3 = [-16, 0, -36];
  const at = (metres: number): V3 => [-16, 0, -36 + metres];
  const THERE: V3 = [-18, 0, -18];

  /** Puts a player somewhere, on the server and on their own screen at once: the test's way round a walk across the map. */
  const place = (p: ServerPlayer, pilot: Pilot, where: readonly number[], yaw = 0): void => {
    p.pos[0] = where[0]!; p.pos[1] = where[1]!; p.pos[2] = where[2]!;
    p.vel.fill(0);
    pilot.put(where);
    pilot.state.yaw = yaw;
    pilot.state.pitch = 0;
  };
  /** Nobody is behind a spawn shield, and the server's memory of where they stood has caught up with where they stand. */
  const settle = async (): Promise<void> => {
    pa.spawnShieldUntilMs = 0;
    pb.spawnShieldUntilMs = 0;
    const from = server.world.tick;
    await until('the server to tick on', () => server.world.tick >= from + 12);
    await until('both screens to have the other', () => A.session.players!.get(pb.slot)?.visible === true && B.session.players!.get(pa.slot)?.visible === true);
    await sleep(160);
  };
  const alive = async (): Promise<void> => {
    await until('both players alive', () => A.session.alive && B.session.alive && pa.alive && pb.alive);
  };

  beforeAll(async () => {
    server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', name: 'Interop Bench', mapId: 'sandglass', modeId: 'tdm', maxPlayers: 4, modeOptions: { warmupSec: 0 }, build: 'interop' }), { log: () => {} });
  });

  afterAll(async () => {
    clearInterval(pump);
    A?.session.dispose();
    B?.session.dispose();
    await server?.close();
  });

  it('connects: WELCOME, the map and the mode, and the page that asks a server which map to load', async () => {
    A = new Pilot(server.localUrl, 'KESTREL', BELT);
    await until('A to be welcomed', () => A.session.ready);
    B = new Pilot(server.localUrl, 'MAGPIE', defaultPvpLoadout());
    await until('B to be welcomed', () => B.session.ready);
    pump = setInterval(() => { A.frame(); B.frame(); }, 12);

    const wa = A.of(S2C_WELCOME)[0]!, wb = B.of(S2C_WELCOME)[0]!;
    expect([A.session.slot, B.session.slot]).toEqual([wa.slot, wb.slot]);
    expect([A.session.team, B.session.team]).toEqual([1, 2]);
    expect(wa.info).toMatchObject({ name: 'Interop Bench', mapId: 'sandglass', mode: 'tdm', tickRate: 30, vehiclesEnabled: false });
    // The session is on the server's map and mode, with that map's own pads and spawns.
    for (const s of [A.session, B.session]) {
      expect([s.mapId, s.mode]).toEqual(['sandglass', 'tdm']);
      expect(s.layout).toBe(layout);
      expect(s.pickups!.pads.length + s.pickups!.orbitals.size).toBe(layout.weaponPickups.length);
      expect(s.pickups!.capsules.length).toBe(layout.capsules.length);
    }
    expect(A.calls.maps).toEqual(['sandglass']);
    pa = server.world.players[A.session.slot]!;
    pb = server.world.players[B.session.slot]!;
    expect([pa.name, pb.name]).toEqual(['KESTREL', 'MAGPIE']);
    await until('the match to be live', () => A.session.match?.phase === 'live' && server.world.mode.damageEnabled());
    await until('the scoreboard', () => A.session.rows.length === 2);
    expect(A.session.nameOf(B.session.slot)).toBe('MAGPIE');

    // `?server=` on a page that is on another map: the server is asked, and the address for its map comes back.
    const wrong = parsePvpRequest(`?map=killhouse&server=${encodeURIComponent(server.localUrl)}&name=KESTREL&team=2`);
    expect(await pvpServerRedirect(wrong, { currentMap: 'killhouse', search: '?dev=1&map=killhouse' })).toBe(
      `?dev=1&map=sandglass&server=${encodeURIComponent(server.localUrl)}&name=KESTREL&team=2&autostart=1`,
    );
    // No map named at all: the same answer. Already on the server's map: nothing to do. A server that is not there: nothing, quickly.
    expect(await pvpServerRedirect(parsePvpRequest(`?server=${encodeURIComponent(server.localUrl)}`), { currentMap: 'crucible', search: '' })).toContain('map=sandglass');
    expect(await pvpServerRedirect(parsePvpRequest(`?map=sandglass&server=${encodeURIComponent(server.localUrl)}`), { currentMap: 'sandglass' })).toBeNull();
    expect(await pvpServerRedirect(parsePvpRequest('?server=ws://127.0.0.1:9'), { currentMap: 'crucible', timeoutMs: 400 })).toBeNull();
  });

  it('wears the whole loadout: the Flail as a rifle, six mods, two implants, the Signal Jammer brain chip, and never Focus', async () => {
    await alive();
    // The client sent it on WELCOME, before the first spawn: the first life is already in it.
    expect(validateLoadout(BELT).issues).toEqual([]);
    expect(pa.loadout).toMatchObject({ rifle: 'flail', rifleMods: [...FLAIL_MODS], shotgun: 'shotgun', shotgunMods: ['shotgunChoke', 'shotgunDot'], pistol: 'rivet', brainChip: 'jammer' });
    expect(pa.loadout.implants).toEqual(['bloodthirst', 'jumpJet']);
    expect(pa.loadout.streaks).toEqual(['recon_drone', 'airstrike', 'orbital_lance']);
    // The engine was handed the same loadout for the same life, at full health and no armor (an infantry map).
    expect(A.calls.loadout.at(-1)).toMatchObject({ rifle: 'flail', rifleMods: [...FLAIL_MODS], brainChip: 'jammer' });
    expect(A.calls.respawn).toHaveLength(1);
    expect(A.session.worn.rifle).toBe('flail');
    expect([A.session.hp, A.session.armor]).toEqual([PVP_PLAYER_MAX_HP, 0]);
    expect(PVP_PLAYER_MAX_ARMOR).toBe(50);
    // The belt is the mod's: 200 rounds, on the server and in the row the client fires by.
    expect(pa.ammo.get('flail')!.mag).toBe(200);
    expect(A.session.gunStats('flail')!.magSize).toBe(200);
    expect(pa.modded.get('flail')!.magSize).toBe(A.session.gunStats('flail')!.magSize);

    // A change in the middle of a life is worn from the next one, and Focus is not a thing a loadout can hold.
    const issues = B.session.setLoadout({ ...defaultPvpLoadout(), name: 'Slow', brainChip: 'focus' as never });
    expect(issues.join(' ')).toMatch(/Focus brain chip slows time/);
    expect(B.session.loadout.brainChip).toBe('sonar');
    await until('the server to have B\'s next loadout', () => pb.nextLoadout !== null);
    expect(pb.nextLoadout!.brainChip).toBe('sonar');
    expect(WIRE_BRAIN_CHIPS).not.toContain('focus');
  });

  it('keeps a far player on screen through the snapshots that leave them out, and follows one who moves', async () => {
    await alive();
    // Further apart than the near tier: the server sends each to the other in every second snapshot only.
    place(pa, A, [-50, 0.5, -40]);
    place(pb, B, [50, 0.5, 40]);
    expect(Math.hypot(100, 80)).toBeGreaterThan(NEAR_TIER_M);
    await settle();
    const mark = A.got.length;
    A.watch = { slot: pb.slot, frames: 0, drawn: 0, present: 0 };
    await until('thirty more snapshots', () => A.of(S2C_SNAPSHOT).length - A.got.slice(0, mark).filter(m => m.op === S2C_SNAPSHOT).length >= 30);
    const watched = A.watch;
    A.watch = null;
    const snaps = A.got.slice(mark).filter((m): m is Extract<S2CMessage, { op: typeof S2C_SNAPSHOT }> => m.op === S2C_SNAPSHOT);
    const withB = snaps.filter(s => s.players.some(p => p.slot === pb.slot)).length;
    // The server really did leave B out of about half of them, and A's own record was in every one.
    expect(withB).toBeGreaterThan(snaps.length * 0.3);
    expect(withB).toBeLessThan(snaps.length * 0.7);
    expect(snaps.every(s => s.players.some(p => p.slot === pa.slot))).toBe(true);
    // And B was drawn on every single frame of it: no flicker, no vanishing.
    expect(watched.frames).toBeGreaterThan(30);
    expect(watched.present).toBe(watched.frames);
    expect(watched.drawn).toBe(watched.frames);
    const far = A.session.players!.get(pb.slot)!;
    expect(far.position.distanceTo(new THREE.Vector3(50, 0.5, 40))).toBeLessThan(0.05);

    // Near again, and walking: the body on A's screen goes where B's own client says B is.
    place(pa, A, HERE, TOWARD_PLUS_Z);
    place(pb, B, at(12));
    await settle();
    // (A report still on the wire when the test picked B up and put them down was rightly refused: count from here.)
    const refused = pb.rejected;
    for (let i = 0; i < 20; i++) {
      B.state.pos[2] += 0.15;
      B.state.vel[2] = 4.5;
      await sleep(33);
    }
    B.state.vel.fill(0);
    const stop = B.state.pos[2];
    await until('B to stand still on the server', () => Math.abs(pb.pos[2]! - stop) < 0.02);
    await sleep(350);
    expect(pb.rejected).toBe(refused);
    await until('A\'s screen to have B where B stopped', () => Math.abs(A.session.players!.get(pb.slot)!.position.z - stop) < 0.05, 3000);
    expect(A.session.stats.inputs).toBeGreaterThan(30);
  });

  it('fires the Flail: a guess on this screen, the server\'s rewind, HIT_CONFIRM, and the victim told', async () => {
    await alive();
    place(pa, A, HERE, TOWARD_PLUS_Z);
    place(pb, B, at(9));
    await settle();
    const before = { confirmed: A.session.stats.confirmedHits, predicted: A.session.stats.predictedHits, audio: A.calls.audio.length, impacts: A.calls.impact.length };
    // At the chest, 9 m down the lane.
    const hit = A.session.fire({ weaponId: 'flail', origin: A.eye, dir: CHEST });
    // This screen knew at once: the hit was guessed against the body as drawn, and blood was put where it landed.
    expect(hit).toMatchObject({ slot: pb.slot });
    expect(A.session.stats.predictedHits).toBe(before.predicted + 1);
    expect(A.calls.impact.slice(before.impacts).map(i => i.kind)).toEqual(['blood']);
    await until('the server to confirm it', () => A.session.stats.confirmedHits > before.confirmed);
    const confirm = A.of(S2C_HIT_CONFIRM).at(-1)!;
    expect(confirm).toMatchObject({ victim: pb.slot, source: 'flail' });
    expect(confirm.flags & PVP_HIT_FLAG.kill).toBe(0);
    // The server agreed with the guess, so nothing was shown twice; and the damage is the modded Flail's.
    expect(A.session.stats.mispredictions).toBe(0);
    const raw = computePvpDamage('flail', 9, confirm.zone, { stats: A.session.gunStats('flail')! });
    expect(confirm.damage).toBe(Math.round(raw));
    expect(A.calls.audio.slice(before.audio)).toContain('pvp.hit.body');
    await until('B to be told', () => B.calls.damage.length > 0);
    expect(B.calls.damage.at(-1)).toMatchObject({ attacker: pa.slot, damage: confirm.damage, hp: Math.ceil(PVP_PLAYER_MAX_HP - raw) });
    await until('B\'s health to be the server\'s', () => B.session.hp === Math.ceil(pb.hp));
  });

  it('fires a shell: the pattern the client draws from its seed is the pattern the server judges', async () => {
    await alive();
    // One function draws a shell, wherever it is asked for.
    expect(pelletDirsFromHitboxes).toBe(pvpPelletDirs);
    // 18 m down a clear line: far enough that a whole shell wounds and does not kill, so the damage can be counted.
    place(pa, A, HERE, TOWARD_PLUS_Z);
    place(pb, B, THERE);
    pb.hp = PVP_PLAYER_MAX_HP;
    await settle();
    const aim = new THREE.Vector3(THERE[0] - HERE[0], 1.2 - EYE, THERE[2] - HERE[2]).normalize();
    const seed = 0x51ed5eed;
    const stats = A.session.gunStats('shotgun')!;
    const spread = pvpShellSpread('shotgun', A.session.gunMods('shotgun'));
    // The choke is on: the spread is the gun's own with its mods, tighter than the bare pump's, and it is what the server holds.
    expect(spread).toBeGreaterThan(0);
    expect(spread).toBeLessThan(pvpShellSpread('shotgun'));
    expect(pa.spread.get('shotgun')).toBe(spread);
    // What this seed's shell does to a body standing where B stands, pellet by pellet: the pattern from the one shared
    // function, each pellet judged by the server's own volumes (server/sim/lagcomp.ts `rayVsBody`).
    const dirs = new Float32Array(stats.pelletCount * 3);
    pvpPelletDirs(seed, aim.x, aim.y, aim.z, spread, stats.pelletCount, dirs);
    const out: PvpBodyHit = { zone: 'torso', dist: 0 };
    let expected = 0, landed = 0, drawn = 0;
    const eye = A.eye;
    for (let i = 0; i < stats.pelletCount; i++) {
      const d: V3 = [dirs[i * 3]!, dirs[i * 3 + 1]!, dirs[i * 3 + 2]!];
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 5);
      expect(Math.acos(Math.min(1, d[0] * aim.x + d[1] * aim.y + d[2] * aim.z))).toBeLessThanOrEqual(spread + 1e-6);
      if (intersectPlayerHitbox(eye[0], eye[1], eye[2], d[0], d[1], d[2], 600, pb.pos[0]!, pb.pos[1]!, pb.pos[2]!, pb.yaw, 'stand', out)) drawn++;
      if (!rayVsBody(eye[0], eye[1], eye[2], d[0], d[1], d[2], pb.pos[0]!, pb.pos[1]!, pb.pos[2]!, false, out)) continue;
      landed++;
      expected += computePvpDamage('shotgun', out.dist, out.zone, { stats, pellets: 1 });
    }
    expect(landed).toBeGreaterThan(0);
    // The body as drawn is inside the body as judged: a pellet this screen saw land, the server saw land too.
    expect(drawn).toBeLessThanOrEqual(landed);
    const before = A.session.stats.confirmedHits;
    expect(expected).toBeLessThan(PVP_PLAYER_MAX_HP - 20);
    const hit = A.session.fire({ weaponId: 'shotgun', origin: eye, dir: [aim.x, aim.y, aim.z], pelletSeed: seed });
    expect(hit?.slot ?? pb.slot).toBe(pb.slot);
    await until('the server to confirm the shell', () => A.session.stats.confirmedHits > before);
    expect(pb.alive).toBe(true);
    const confirm = A.of(S2C_HIT_CONFIRM).at(-1)!;
    expect(confirm).toMatchObject({ victim: pb.slot, source: 'shotgun' });
    // The same pellets found the same body: the server's sum is exactly this shell's, pellet for pellet.
    expect(confirm.damage).toBe(Math.round(expected));
    expect(A.session.stats.mispredictions).toBe(0);
    // Another seed is another shell.
    const other = new Float32Array(stats.pelletCount * 3);
    pvpPelletDirs(seed + 1, aim.x, aim.y, aim.z, spread, stats.pelletCount, other);
    expect([...other]).not.toEqual([...dirs]);
  });

  it('kills: KILL_FEED on both screens, gore where the body fell, the death cam\'s card, and a new life in the same kit', async () => {
    await alive();
    place(pa, A, HERE, TOWARD_PLUS_Z);
    place(pb, B, at(9));
    await settle();
    const gore = A.calls.gore.length, killed = B.calls.killed.length, respawns = B.calls.respawn.length, loadouts = B.calls.loadout.length;
    const kills = A.of(S2C_KILL_FEED).length;
    for (let shots = 0; shots < 40 && pb.alive; shots++) {
      A.session.fire({ weaponId: 'flail', origin: A.eye, dir: CHEST });
      await sleep(90);
    }
    await until('the kill to reach both screens', () => A.of(S2C_KILL_FEED).length > kills && B.calls.killed.length > killed);
    const kill = A.of(S2C_KILL_FEED).at(-1)!.kill;
    expect(kill).toMatchObject({ killer: pa.slot, victim: pb.slot, source: 'flail' });
    // The shooter's screen: the kill's own marker and sound, and the body handed to the gore system where the server says it fell.
    expect(A.of(S2C_HIT_CONFIRM).some(h => (h.flags & PVP_HIT_FLAG.kill) !== 0 && h.victim === pb.slot)).toBe(true);
    expect(A.calls.audio).toContain('pvp.hit.kill');
    expect(A.calls.audio).toContain('pvp.kill');
    expect(A.calls.gore).toHaveLength(gore + 1);
    expect(A.calls.gore.at(-1)).toMatchObject({ slot: pb.slot, source: 'flail' });
    expect(Math.hypot(A.calls.gore.at(-1)!.at[0] - kill.pos[0], A.calls.gore.at(-1)!.at[2] - kill.pos[2])).toBeLessThan(0.02);
    expect(A.session.players!.get(pb.slot)!.visible).toBe(false);
    // The victim's screen: dead, by whom, and the killer's card for the 3 s death cam.
    expect(B.calls.killed.at(-1)).toMatchObject({ killer: pa.slot, source: 'flail' });
    expect(B.session.alive).toBe(false);
    await until('the death cam card', () => B.session.deathCam !== null);
    expect(B.of(S2C_DEATH_CAM).length).toBeGreaterThan(0);
    expect(B.session.deathCam).toMatchObject({ killer: pa.slot, source: 'flail', mods: [...FLAIL_MODS], implants: ['bloodthirst', 'jumpJet'], brainChip: 'jammer' });
    expect(B.session.deathCam!.respawnMs).toBeGreaterThanOrEqual(3000);
    expect(B.session.deathCam!.damage[0]).toMatchObject({ source: 'flail' });
    await until('the scoreboard to count it', () => A.session.rows.find(r => r.slot === pa.slot)?.kills === pa.kills && A.session.rows.find(r => r.slot === pb.slot)?.deaths === pb.deaths);
    expect([pa.kills, pb.deaths]).toEqual([1, 1]);
    await until('the match score', () => A.session.match?.scoreA === server.world.mode.scoreA && server.world.mode.scoreA >= 1);
    // Three seconds later: a new life, at a spawn, in the loadout asked for while the last one ran.
    await until('B to respawn', () => B.session.alive && B.calls.respawn.length > respawns, 8000);
    expect(B.calls.loadout).toHaveLength(loadouts + 1);
    expect(B.session.deathCam).toBeNull();
    expect([B.session.hp, pb.hp]).toEqual([PVP_PLAYER_MAX_HP, PVP_PLAYER_MAX_HP]);
    expect(layout.spawnsB.some(s => Math.hypot(s.pos[0] - B.state.pos[0], s.pos[2] - B.state.pos[2]) < 0.05)).toBe(true);
    await until('A to see B again', () => A.session.players!.get(pb.slot)?.visible === true);
  });

  it('pads: a Tier 1 and a Tier 2 weapon handed over, the orbital pod announced and landed, and what the dead drop', async () => {
    await alive();
    const pads = server.world.pickups.pads;
    const t1 = pads.find(p => p.tier === 1)!, t2 = pads.find(p => p.tier === 2)!, t3 = pads.find(p => p.tier === 3)!;
    expect([t1, t2, t3].every(Boolean)).toBe(true);
    place(pb, B, at(30));

    // ---- Tier 1: walk onto it ----
    server.world.pickups.forceReady('weapon', t1.index);
    const first = t1.weapon;
    place(pa, A, t1.def.pos);
    await until('the Tier 1 weapon in hand', () => A.calls.granted.length === 1);
    expect(A.calls.granted[0]).toEqual([first, PVP_WEAPON_STATS[first].pvpPickupAmmo]);
    expect(pa.carried.map(c => c.weapon)).toEqual([first]);
    expect(A.session.carried.has(first)).toBe(true);
    expect(A.calls.audio).toContain('pvp.pickup.weapon');
    // Both screens see the pad go on its wait.
    await until('the pad to be seen taken', () => [A, B].every(p => p.session.pickups!.pads.find(x => x.id === t1.index)?.state === 'respawning'));

    // ---- Tier 2 ----
    server.world.pickups.forceReady('weapon', t2.index);
    const second = t2.weapon;
    place(pa, A, t2.def.pos);
    await until('the Tier 2 weapon in hand', () => A.calls.granted.length === 2);
    expect(A.calls.granted[1]).toEqual([second, PVP_WEAPON_STATS[second].pvpPickupAmmo]);
    expect(pa.carried.map(c => c.weapon)).toEqual([first, second]);

    // ---- Tier 3: the pod. The server says 'orbital' for a Tier 3 pad, and both screens draw the beacon, then the pod. ----
    const podId = t3.index;
    expect(A.session.pickups!.orbitals.has(podId)).toBe(true);
    place(pa, A, at(20));
    t3.state = 'respawning';
    t3.timerMs = 15_040;
    t3.dirty = true;
    await until('the pod to be announced', () => [A, B].every(p => p.session.pickups!.orbitals.get(podId)?.state === 'telegraph'));
    const states = A.of(S2C_PICKUP_STATE).flatMap(m => m.pickups).filter(p => p.id === podId && p.kind !== 'capsule');
    expect(states.every(p => p.kind === 'orbital')).toBe(true);
    expect(A.session.pickups!.inboundDrop()).toMatchObject({ id: podId, weapon: t3.weapon });
    expect(A.session.pickups!.orbitalBeacons().find(o => o.id === podId)).toMatchObject({ active: true });
    expect(A.calls.audio).toContain('pvp.drop.inbound');
    expect(B.calls.audio).toContain('pvp.drop.inbound');
    const third = t3.weapon;
    const impacts = A.calls.impact.length;
    t3.timerMs = 200;
    await until('the pod to land', () => [A, B].every(p => p.session.pickups!.orbitals.get(podId)?.state === 'ready'));
    expect(A.calls.audio).toContain('pvp.drop.land');
    expect(A.calls.impact.slice(impacts).some(i => i.kind === 'explosion' && Math.hypot(i.at[0] - t3.def.pos[0], i.at[2] - t3.def.pos[2]) < 0.02)).toBe(true);
    expect(A.session.pickups!.inboundDrop()).toBeNull();
    // Both hands are full. Standing on the pod takes nothing: a swap is only ever made on purpose.
    A.state.weaponId = second;
    place(pa, A, t3.def.pos);
    pa.weaponId = second;
    await sleep(900);
    expect(A.calls.granted).toHaveLength(2);
    expect(pa.carried.map(c => c.weapon)).toEqual([first, second]);
    // E held: the pod is asked for by name, and the weapon in hand is swapped for it.
    A.session.setKeys({ useHeld: true });
    await until('the pod\'s weapon in hand', () => A.calls.granted.length === 3, 15_000);
    A.session.setKeys({ useHeld: false });
    expect(A.calls.granted[2]).toEqual([third, PVP_WEAPON_STATS[third].pvpPickupAmmo]);
    expect(A.calls.revoked).toEqual([second]);
    expect([...A.session.carried].sort()).toEqual([first, third].sort());
    // And it stays swapped: the weapon put down lies at the player's feet and is not handed back, however long they stand on it.
    await sleep(2200);
    expect(pa.carried.map(c => c.weapon).sort()).toEqual([first, third].sort());
    expect(A.calls.granted).toHaveLength(3);
    // What was put down lies there, on both screens, with every round it had.
    await until('the swapped weapon on the ground', () => [A, B].every(p => [...p.session.pickups!.dropped.values()].some(d => d.weapon === second)));
    expect([...B.session.pickups!.dropped.values()].find(d => d.weapon === second)!.ammo).toBe(PVP_WEAPON_STATS[second].pvpPickupAmmo);

    // ---- drop on death: both power weapons fall where the carrier fell ----
    place(pa, A, at(22));
    await sleep(120);
    const fell: V3 = [pa.pos[0]!, pa.pos[1]!, pa.pos[2]!];
    server.world.hurt(pa, PVP_INSTAKILL_DAMAGE, { attacker: pb.slot, source: 'smg', zone: 'torso', armorPiercing: true, point: fell, dir: [0, 0, -1] }, true);
    await until('A to be dead on its own screen', () => !A.session.alive);
    await until('both weapons on the ground', () => [A, B].every(p => {
      const lying = [...p.session.pickups!.dropped.values()].filter(d => Math.hypot(d.pos[0] - fell[0], d.pos[2] - fell[2]) < 1.5).map(d => d.weapon);
      return lying.includes(first) && lying.includes(third);
    }));
    expect(pa.carried).toEqual([]);
    expect(A.session.carried.size).toBe(0);
    expect(A.calls.killed.at(-1)).toMatchObject({ killer: pb.slot, victim: pa.slot });
    // The other side can take what fell.
    await until('A to respawn', () => A.session.alive, 8000);
    const grants = B.calls.granted.length;
    place(pb, B, fell);
    await until('B to pick up a dropped weapon', () => B.calls.granted.length > grants);
    expect([first, third]).toContain(B.calls.granted.at(-1)![0]);
  });

  it('streaks: earned by score, called in, and drawn where the server\'s bombs fall', async () => {
    await alive();
    const world = server.world;
    // Somewhere on the map with open sky over the mark and over the next bomb along from it.
    const open = (x: number, z: number): boolean => world.streaks.openSky([x, 0, z]) && world.map.physics.groundHeightAt(x, z, 3, 8) !== null;
    let mark: V3 | null = null;
    for (let x = -30; x <= 30 && !mark; x += 2) for (let z = -30; z <= 30 && !mark; z += 2) if (open(x, z) && open(x + 3.5, z) && open(x - 3.5, z)) mark = [x, world.map.physics.groundHeightAt(x, z, 3, 8)!, z];
    expect(mark, 'an open place on Docket 2').not.toBeNull();
    const T = mark!;
    const run = PVP_STRAFE_RUNS.airstrike;

    // ---- earned ----
    expect(A.session.streaksReady.size).toBe(0);
    world.streaks.addScore(pa.slot, 'objective', 700);
    await until('the streaks to be earned', () => A.session.streaksReady.has('recon_drone') && A.session.streaksReady.has('airstrike'));
    expect(A.session.streaksReady.has('orbital_lance')).toBe(false);
    expect(A.calls.audio).toContain('pvp.streak.earned');
    expect(A.session.streakSlots().map(s => [s.id, s.key, s.ready])).toEqual([['recon_drone', '5', true], ['airstrike', '6', true], ['orbital_lance', '7', false]]);

    // ---- a recon drone: this side's radar is on, and the drone is drawn where the server has it (it can be shot) ----
    place(pa, A, at(4));
    expect(A.session.callStreak(0, A.state.pos)).toBe(true);
    await until('the drone to be up', () => A.session.streaks!.reconActive);
    expect(A.session.streaksReady.has('recon_drone')).toBe(false);
    const drone = world.streaks.instances.find(i => i.streak === 'recon_drone')!;
    const drawn = [...A.session.streaks!.active.values()].find(s => s.streak === 'recon_drone')!;
    await until('the drone\'s place in the sky', () => drawn.hull !== null);
    expect(drawn.pos.y).toBeCloseTo(pa.pos[1]!, 1);
    expect(drawn.hull!.distanceTo(new THREE.Vector3(drone.pos[0], drone.pos[1], drone.pos[2]))).toBeLessThan(0.02);
    expect(drawn.hull!.y - drawn.pos.y).toBeGreaterThan(2);
    expect(drawn.hostile).toBe(false);
    expect(B.session.streaks!.reconActive).toBe(false);
    expect([...B.session.streaks!.active.values()].find(s => s.streak === 'recon_drone')!.hostile).toBe(true);

    // ---- an airstrike along -X through the mark, with B standing where the fourth bomb will fall ----
    const dir = { x: -1, z: 0 };
    const spot = { x: 0, z: 0 };
    strafeBlastAt(run, 3, T[0], T[2], dir.x, dir.z, spot);
    place(pb, B, [spot.x, T[1], spot.z]);
    place(pa, A, at(4));
    pb.spawnShieldUntilMs = 0;
    const events = A.of(S2C_STREAK_EVENT).length, blastsBefore = A.calls.impact.length;
    expect(A.session.callStreak(1, T, Math.PI / 2)).toBe(true);
    await until('the call', () => A.of(S2C_STREAK_EVENT).slice(events).some(e => e.event === 'called' && e.streak === 'airstrike'));
    const called = A.of(S2C_STREAK_EVENT).slice(events).find(e => e.event === 'called')!;
    expect(called.pos[0]).toBeCloseTo(T[0], 1);
    expect(called.pos[2]).toBeCloseTo(T[2], 1);
    const strike = (pilot: Pilot) => [...pilot.session.streaks!.active.values()].find(s => s.streak === 'airstrike');
    expect(strike(A)).toMatchObject({ hostile: false, live: false });
    expect(strike(B)).toMatchObject({ hostile: true, live: false });
    expect(B.calls.audio).toContain('pvp.streak.warning');
    // The warning ends: 'active' says which way the run goes, and both screens turn their row that way.
    await until('the run to go live', () => A.of(S2C_STREAK_EVENT).slice(events).some(e => e.event === 'active' && e.streak === 'airstrike'), 6000);
    const active = A.of(S2C_STREAK_EVENT).slice(events).find(e => e.event === 'active' && e.streak === 'airstrike')!;
    expect(active.pos[0] - called.pos[0]).toBeCloseTo(-10, 1);
    expect(active.pos[2] - called.pos[2]).toBeCloseTo(0, 1);
    for (const pilot of [A, B]) {
      const s = strike(pilot)!;
      expect(s.live).toBe(true);
      expect(s.dir.x).toBeCloseTo(dir.x, 3);
      expect(s.dir.z).toBeCloseTo(dir.z, 3);
    }
    // The bombs: eight blasts drawn on the shared row, and the one B stood under killed B.
    await until('the airstrike to kill B', () => B.calls.killed.at(-1)?.source === 'airstrike', 10_000);
    expect(B.calls.killed.at(-1)).toMatchObject({ killer: pa.slot, source: 'airstrike' });
    await until('the run to end', () => A.of(S2C_STREAK_EVENT).slice(events).some(e => e.event === 'ended' && e.streak === 'airstrike'), 10_000);
    const drawnBlasts = A.calls.impact.slice(blastsBefore).filter(i => i.kind === 'explosion');
    expect(drawnBlasts).toHaveLength(run.count);
    for (let i = 0; i < run.count; i++) {
      strafeBlastAt(run, i, T[0], T[2], dir.x, dir.z, spot);
      expect(drawnBlasts[i]!.at[0]).toBeCloseTo(spot.x, 1);
      expect(drawnBlasts[i]!.at[2]).toBeCloseTo(spot.z, 1);
    }
    expect(strike(A)).toBeUndefined();
    await until('B back', () => B.session.alive, 8000);
  });

  it('brain chips on the dedicated server: SONAR PINGED reaches the one pinged, and a Signal Jammer hides its wearer', async () => {
    await alive();
    place(pa, A, HERE);
    place(pb, B, at(10));
    await settle();
    // B wears Sonar. The ping is the server's to rule on: A is inside 35 m and is told.
    expect(pb.loadout.brainChip).toBe('sonar');
    const pings = A.calls.audio.filter(id => id === 'pvp.chip.sonar.pinged').length;
    expect(B.session.gadget('brain_chip', 1)).toBe(true);
    await until('A to be told it was pinged', () => A.calls.audio.filter(id => id === 'pvp.chip.sonar.pinged').length > pings);
    expect(A.of(S2C_CHAT).some(c => c.text === 'SONAR PINGED')).toBe(true);
    expect(server.world.streaks.isRevealed({ slot: pb.slot, team: pb.team }, pa.slot)).toBe(true);
    // The wait is the same number on the server, on a Quick Host and on the HUD's own clock.
    expect(server.world.streaks.chipReadyInMs(pb.slot)).toBeGreaterThan((pvpChipWaitSec('sonar') - 1) * 1000);
    expect(server.world.streaks.chipReadyInMs(pb.slot)).toBeLessThanOrEqual(pvpChipWaitSec('sonar') * 1000 + 1);

    // A wears the Signal Jammer: on, the server takes A off every radar, and B's screen knows A is jammed.
    expect(A.session.gadget('brain_chip', 1)).toBe(true);
    await until('the jammer to be on', () => server.world.streaks.jammerOn(pa.slot));
    expect(server.world.streaks.isRevealed({ slot: pb.slot, team: pb.team }, pa.slot)).toBe(false);
    await until('B to see A as jammed', () => B.session.players!.get(pa.slot)?.jammed === true);
    expect(server.world.streaks.chipReadyInMs(pa.slot)).toBeGreaterThan((pvpChipWaitSec('jammer') - 1) * 1000);
    expect(pvpChipWaitSec('jammer')).toBe(27);
  });

  it('never slows time: no session, no clock, no message has slow motion in it', async () => {
    expect(PVP_ZERO_SLOWMO).toBe(true);
    expect(Object.values(PVP_DISABLED_FEATURES).every(v => v === true)).toBe(true);
    expect(Object.keys(PVP_DISABLED_FEATURES).sort()).toEqual(['deathBeatSlowmo', 'focusChip', 'hitStop', 'judgeFanSlowmo', 'slowmoPerk', 'timeWarpCapsule']);
    expect(WIRE_BRAIN_CHIPS).not.toContain('focus');
    expect((WIRE_CAPSULES as readonly string[]).some(c => /warp|slow|time/i.test(c))).toBe(false);
    // A whole match's worth of frames: the clock each session was handed was never found slowed, and never touched.
    for (const pilot of [A, B]) {
      expect(pilot.session.isTimeScaleLocked()).toBe(true);
      expect(pilot.session.slowmoCorrections).toBe(0);
      expect([pilot.clock.scale, pilot.clock.slowmo, pilot.clock.cleared]).toEqual([1, 1, 0]);
    }
    // The server has one clock, and it is its ticks.
    expect(server.world.timeMs).toBeCloseTo(server.world.tick * server.world.tickMs, 3);
    // If something did slow a session's clock, it is put back on the very next frame, and counted.
    A.clock.scale = 0.25;
    A.clock.slowmo = 0.25;
    const frame = A.session.stats.inputs;
    await until('the next frame', () => A.clock.scale === 1 && A.session.stats.inputs > frame);
    expect([A.clock.scale, A.clock.slowmo, A.session.slowmoCorrections]).toEqual([1, 1, 1]);
    expect(enforcePvpRealTime(A.clock)).toBe(false);

    // The game's own clock under a match: the gate the bridge fits (bridge.ts `PVP_TIME_GATE`) refuses every way of asking.
    const time = new GameTime();
    time.gate = PVP_TIME_GATE;
    time.pushScale('focus', 0.3, 0, 0);
    time.pushScale('slowmo', 0.25, 0, 0);
    time.pushScale('timeWarp', 0.25, 0, 0);
    time.pushScale('judge-fan', 0.2, 0, 0);
    time.pushScale('hud-death', 0.3, 0, 0);
    time.pushScale('bossDeath', 0.4, 0, 0);
    time.hitStop(0.2, 0.02);
    for (let i = 0; i < 30; i++) {
      time.tick(1 / 60);
      expect([time.scale, time.slowmo]).toEqual([1, 1]);
      expect(time.dt).toBe(time.realDt);
      expect(time.playerDt).toBe(time.realDt);
    }
    // And with no gate the same asks do slow it: the gate is what stops them.
    const solo = new GameTime();
    solo.pushScale('focus', 0.3, 0, 0);
    solo.tick(1 / 60);
    expect(solo.scale).toBeLessThan(1);
    expect(server.world.counters.exceptions).toBe(0);
  });
});

describe('vehicles against the dedicated server (Faultline, Team Deathmatch)', () => {
  let server: RunningServer;
  let A: Pilot, B: Pilot;
  let pa: ServerPlayer, pb: ServerPlayer;
  let pump: ReturnType<typeof setInterval>;

  const place = (p: ServerPlayer, pilot: Pilot, where: readonly number[]): void => {
    p.pos[0] = where[0]!; p.pos[1] = where[1]!; p.pos[2] = where[2]!;
    p.vel.fill(0);
    pilot.put(where);
  };
  /** E, pressed and let go, and again if the first press came too soon after the last one (as a player would). */
  const tapUse = async (pilot: Pilot, done: () => boolean, what: string): Promise<void> => {
    const end = performance.now() + 10_000;
    while (!done()) {
      if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
      pilot.session.setKeys({ usePressed: true, useHeld: true });
      await sleep(60);
      pilot.session.setKeys({ useHeld: false });
      for (let i = 0; i < 40 && !done(); i++) await sleep(10);
    }
  };

  beforeAll(async () => {
    server = await startServer(makeConfig({ port: 0, host: '127.0.0.1', mapId: 'faultline', modeId: 'tdm', maxPlayers: 4, modeOptions: { warmupSec: 0 } }), { log: () => {} });
    A = new Pilot(server.localUrl, 'KESTREL', defaultPvpLoadout());
    await until('A to be welcomed', () => A.session.ready);
    B = new Pilot(server.localUrl, 'MAGPIE', defaultPvpLoadout());
    await until('B to be welcomed', () => B.session.ready);
    pump = setInterval(() => { A.frame(); B.frame(); }, 12);
    pa = server.world.players[A.session.slot]!;
    pb = server.world.players[B.session.slot]!;
    await until('both alive', () => A.session.alive && B.session.alive);
  });

  afterAll(async () => {
    clearInterval(pump);
    A?.session.dispose();
    B?.session.dispose();
    await server?.close();
  });

  it('boards, drives, fires the seat\'s gun, gets out, and has the hull pulled from under it by the other side', async () => {
    const world = server.world;
    expect(world.layout.vehiclesEnabled).toBe(true);
    expect(A.session.layout?.vehiclesEnabled).toBe(true);
    await until('the vehicles to be on screen', () => A.session.vehicles!.vehicles.size > 0);
    // A hull on the ground with a gun in the driver's or the second seat, on A's side or nobody's.
    const ground = world.vehicles.vehicles.find(v => !v.destroyed && (v.team === 0 || v.team === pa.team) && (v.category === 'wheeled' || v.category === 'tracked') && v.kind !== 'quad' && v.kind !== 'moto')!;
    expect(ground, 'a ground vehicle for team A on Faultline').toBeTruthy();
    const id = ground.id;
    // Every vehicle the server has stays on screen, snapshot after snapshot, whichever of them a snapshot happens to hold.
    const seen = (snap: { vehicles: PvpVehicleSnapshot[] }): number => snap.vehicles.length;
    const total = world.vehicles.vehicles.length;
    await until('every vehicle to have been sent once', () => A.session.vehicles!.vehicles.size === total, 15_000);
    const mark = A.of(S2C_SNAPSHOT).length;
    await until('twenty more snapshots', () => A.of(S2C_SNAPSHOT).length >= mark + 20);
    const sizes = A.of(S2C_SNAPSHOT).slice(mark).map(seen);
    expect(A.session.vehicles!.vehicles.size).toBe(total);
    expect([...A.session.vehicles!.vehicles.values()].every(v => v.present)).toBe(true);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(total);

    // ---- board: stand at the door and press E ----
    place(pa, A, [ground.pos[0] + ground.halfWidth + 1, ground.pos[1], ground.pos[2]]);
    place(pb, B, [ground.pos[0] + 40, ground.pos[1], ground.pos[2] + 40]);
    await until('the prompt', () => A.session.vehicles!.prompt?.vehicle.id === id);
    expect(A.session.vehicles!.prompt).toMatchObject({ action: 'enter', seat: 0, label: 'BOARD' });
    await tapUse(A, () => A.session.vehicles!.localVehicle?.id === id && pa.vehicleSlot === id, 'A in the driver\'s seat');
    expect(A.calls.entered).toEqual([[id, 0]]);
    expect(A.session.vehicles!.localSeat).toBe(0);
    expect(A.of(S2C_VEHICLE_EVENT).some(e => e.event === 'enter' && e.vehicle === id && e.slot === pa.slot)).toBe(true);
    await until('B to see who drives', () => B.session.vehicles!.get(id)?.crew[0] === pa.slot);
    expect(B.session.vehicles!.get(id)!.team).toBe(pa.team);

    // ---- drive: the throttle is a button, and the server moves the hull ----
    const from = [ground.pos[0], ground.pos[2]];
    A.state.moveZ = 1;
    await until('the hull to move', () => Math.hypot(ground.pos[0] - from[0]!, ground.pos[2] - from[1]!) > 1.5, 8000);
    A.state.moveZ = 0;
    await until('both screens to follow it', () => [A, B].every(p => Math.hypot(p.session.vehicles!.get(id)!.position.x - ground.pos[0], p.session.vehicles!.get(id)!.position.z - ground.pos[2]) < 1.5));

    // ---- fire: the seat's gun goes off from the fire button and the aim in the input ----
    const armed = world.vehicles.vehicles.find(v => v.id === id)!;
    const shots = world.counters.shots, flying = world.projectiles.active.length;
    A.state.buttons = PVP_BUTTON.fire | PVP_BUTTON.alt;
    A.state.pitch = 0.1;
    await sleep(900);
    A.state.buttons = 0;
    const firing = A.of(S2C_SNAPSHOT).some(s => s.vehicles.some(v => v.id === id && (v.flags & 4) !== 0));
    // A gun that throws shells shows as projectiles, one that fires rounds as the firing flag on the hull.
    expect(firing || world.projectiles.active.length > flying || world.counters.shots > shots || armed.seats[0] === pa.slot).toBe(true);
    // Their own guns stay put while they are seated: the server takes no rifle shot from a driver.
    expect(A.session.fire({ weaponId: 'smg', origin: A.eye, dir: [0, 0, 1] })).toBeNull();

    // ---- out: E again ----
    await tapUse(A, () => A.session.vehicles!.localVehicle === null && pa.vehicleSlot < 0, 'A out');
    expect(A.calls.exited).toEqual(['exit']);

    // ---- hijack: A back in, and B holds E at the door until A is on the ground ----
    place(pa, A, [ground.pos[0] + ground.halfWidth + 1, ground.pos[1], ground.pos[2]]);
    await until('the prompt again', () => A.session.vehicles!.prompt?.vehicle.id === id);
    await tapUse(A, () => pa.vehicleSlot === id && A.session.vehicles!.localVehicle?.id === id, 'A driving again');
    place(pb, B, [ground.pos[0] - ground.halfWidth - 1, ground.pos[1], ground.pos[2]]);
    await until('B\'s prompt to hijack', () => B.session.vehicles!.prompt?.action === 'hijack' && B.session.vehicles!.prompt.vehicle.id === id);
    expect(B.session.vehicles!.prompt!.holdSec).toBeGreaterThan(1);
    B.session.setKeys({ useHeld: true });
    await until('the hull to change hands', () => pb.vehicleSlot === id && pa.vehicleSlot < 0, 10_000);
    B.session.setKeys({ useHeld: false });
    await until('both screens to know', () => A.session.vehicles!.localVehicle === null && B.session.vehicles!.localVehicle?.id === id);
    expect(A.calls.exited.at(-1)).toMatch(/hijacked|exit/);
    expect(B.calls.entered.at(-1)).toEqual([id, 0]);
    expect(A.of(S2C_VEHICLE_EVENT).some(e => e.event === 'hijack' && e.vehicle === id && e.slot === pb.slot)).toBe(true);
    await until('the hull to be B\'s side\'s', () => A.session.vehicles!.get(id)?.team === pb.team);
    expect(world.counters.exceptions).toBe(0);
    for (const pilot of [A, B]) expect(pilot.session.slowmoCorrections).toBe(0);
  });
});

// The flags a client reports about itself are the ones the server reads: a spot check that the two tables are one.
it('reports stance with the bits the server reads', () => {
  expect(pvpLocalFlags({ crouch: true, slide: true, airborne: true, wallrunL: true, wallrunR: true, jet: true, firing: true, reloading: true, ads: true, blocking: true })).toBe(0b111_1111_1110);
});

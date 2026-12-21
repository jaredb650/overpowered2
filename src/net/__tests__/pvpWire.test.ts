/**
 * The PVP wire codec (src/net/pvpWire.ts): every message there and back, 64 slots, the size of a snapshot, how far the
 * packing moves a number, and that a frame that is not one of ours is null and never an exception.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { WeaponId } from '../../core/gameplay';
import { PVP_BRAIN_CHIP_ORDER, PVP_CAPSULES, PVP_IMPLANT_ORDER, PVP_STREAK_ORDER, PVP_WEAPON_STATS } from '../../pvp/balance';
import { PVP_PRESETS, validateLoadout } from '../../pvp/loadout';
import { PVP_MAX_SLOTS, PVP_NO_SLOT, PVP_PLAYER_FLAG, type PvpPlayerSnapshot, type PvpVehicleSnapshot } from '../../pvp/types';
import { DRIVE_VEHICLE_ORDER } from '../../vehicles/drive/data';
import { WEAPONS } from '../../weapons/data';
import * as wire from '../pvpWire';
import {
  C2S_CHAT, C2S_FIRE, C2S_GADGET, C2S_HELLO, C2S_INPUT, C2S_LOADOUT_SET, C2S_MELEE, C2S_OPS, C2S_PICKUP_REQ, C2S_PING, C2S_RELOAD,
  C2S_STREAK_REQ, C2S_TEAM_REQ, C2S_VEHICLE_REQ, C2S_VOTE, PLAYER_RECORD_BYTES, PVP_BUTTON, PVP_HIT_FLAG, PVP_PROTOCOL_VERSION,
  S2C_CHAT, S2C_DAMAGE_TAKEN, S2C_DEATH_CAM, S2C_ERROR, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_MATCH_STATE, S2C_OBJECTIVE_STATE, S2C_OPS,
  S2C_PICKUP_STATE, S2C_PONG, S2C_SCOREBOARD, S2C_SNAPSHOT, S2C_STREAK_EVENT, S2C_VEHICLE_EVENT, S2C_VOTE_STATE, S2C_WEAPON_KIT, S2C_WELCOME,
  SNAPSHOT_HEADER_BYTES, VEHICLE_RECORD_BYTES, WIRE_BRAIN_CHIPS, WIRE_CAPSULES, WIRE_ERRORS, WIRE_FATAL_ERRORS, WIRE_IMPLANTS, WIRE_LIMITS,
  WIRE_MAX_SLOTS, WIRE_NO_SLOT, WIRE_SOURCES, WIRE_SOURCE_BASE, WIRE_STREAKS, WIRE_VEHICLES, WIRE_WEAPONS, decodeC2S, decodeS2C,
  decodeSnapshot, encodeC2S, encodeS2C, peekOp, snapshotBytes, sourceFromIndex, sourceToIndex, weaponFromIndex, weaponToIndex,
  type C2SMessage, type S2CMessage, type S2CSnapshot,
} from '../pvpWire';

const TAU = Math.PI * 2;

/** Deep equality, with numbers allowed to differ by `tol`: what the packing may move them. */
function close(actual: unknown, expected: unknown, tol: number, path = 'msg'): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(Math.abs((actual as number) - expected), `${path}: ${String(actual)} vs ${expected}`).toBeLessThanOrEqual(tol);
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, path).toBe(expected.length);
    expected.forEach((e, i) => close((actual as unknown[])[i], e, tol, `${path}[${i}]`));
  } else if (expected && typeof expected === 'object') {
    expect(actual && typeof actual === 'object', path).toBe(true);
    expect(Object.keys(actual as object).sort(), path).toEqual(Object.keys(expected).sort());
    for (const k of Object.keys(expected)) close((actual as Record<string, unknown>)[k], (expected as Record<string, unknown>)[k], tol, `${path}.${k}`);
  } else {
    expect(actual, path).toBe(expected);
  }
}

function player(slot: number, over: Partial<PvpPlayerSnapshot> = {}): PvpPlayerSnapshot {
  return {
    slot, team: ((slot % 2) + 1) as 1 | 2, pos: [slot * 3.25 - 40, 1.7 + slot * 0.01, -12.5 + slot], vel: [slot * 0.5 - 8, -2.5, 14],
    yaw: (slot * 0.37) % TAU, pitch: ((slot % 9) - 4) * 0.3, hp: 150 - slot, armor: slot % 51,
    flags: PVP_PLAYER_FLAG.alive | (slot % 2 ? PVP_PLAYER_FLAG.slide : PVP_PLAYER_FLAG.airborne),
    weaponId: WIRE_WEAPONS[slot % WIRE_WEAPONS.length]!, vehicleSlot: -1, vehicleSeat: 0, ...over,
  };
}

function vehicle(id: number, over: Partial<PvpVehicleSnapshot> = {}): PvpVehicleSnapshot {
  const half = Math.SQRT1_2;
  return {
    id, kind: WIRE_VEHICLES[id % WIRE_VEHICLES.length]!, team: 1, flags: 3, hp: 1800, pos: [120.5, 4, -300.25], vel: [22, 0, -9.5],
    quat: [0, half, 0, half], turretYaw: 0.75, turretPitch: -0.2, ...over,
  };
}

function snapshot(players: number, vehicles = 0): S2CSnapshot {
  return {
    op: S2C_SNAPSHOT, tick: 123456, timeMs: 4_000_000_000, ackSeq: 98765,
    players: Array.from({ length: players }, (_, i) => player(i)),
    vehicles: Array.from({ length: vehicles }, (_, i) => vehicle(i)),
  };
}

/** One of every client message. */
const C2S_SAMPLES: C2SMessage[] = [
  { op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'KESTREL', build: 'a1b2c3d', password: 'hunter2', token: 'tok-0001' },
  { op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'Zoë 火', build: '', password: '', token: '' },
  {
    op: C2S_INPUT, seq: 4_000_000_001, tick: 7777, buttons: PVP_BUTTON.fire | PVP_BUTTON.dash | PVP_BUTTON.chip, moveX: -1, moveZ: 0.5,
    pos: [12.5, 3.25, -480.75], vel: [10, -4.5, 26], yaw: 4.2, pitch: -0.9, flags: PVP_PLAYER_FLAG.alive | PVP_PLAYER_FLAG.wallrunR, weaponId: 'flail',
  },
  { op: C2S_INPUT, seq: 0, tick: 0, buttons: 0, moveX: 0, moveZ: 0, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 0, weaponId: null },
  { op: C2S_FIRE, seq: 31, tick: 9001, weaponId: 'harrow', origin: [1.5, 1.75, -2.25], dir: [0, 0, -1], pelletSeed: 0xdeadbeef, alt: false, charge: 0 },
  { op: C2S_FIRE, seq: 32, tick: 9002, weaponId: 'deuce', origin: [0, 2, 0], dir: [0.6, 0, 0.8], pelletSeed: 7, alt: true, charge: 1 },
  { op: C2S_MELEE, seq: 5, tick: 12, weaponId: 'sword', kind: 'lunge', origin: [3, 1.5, 3], dir: [1, 0, 0] },
  { op: C2S_RELOAD, weaponId: 'thresher' },
  { op: C2S_GADGET, seq: 6, tick: 13, kind: 'grenade', origin: [3, 1.5, 3], dir: [0, 1, 0], charge: 0.6 },
  { op: C2S_GADGET, seq: 7, tick: 14, kind: 'brain_chip', origin: [0, 0, 0], dir: [0, 0, 1], charge: 0 },
  { op: C2S_PICKUP_REQ, kind: 'orbital', id: 65535 },
  { op: C2S_VEHICLE_REQ, action: 'hijack', vehicle: 17, seat: 2 },
  { op: C2S_STREAK_REQ, streak: 'tactical_nuke', target: [250.5, 0, -90.25], yaw: 1.25 },
  { op: C2S_LOADOUT_SET, preset: 4, loadout: PVP_PRESETS[4] },
  { op: C2S_TEAM_REQ, team: 2 },
  { op: C2S_TEAM_REQ, team: 0 },
  { op: C2S_TEAM_REQ, team: 'auto' },
  { op: C2S_VOTE, vote: 3, choice: 1 },
  { op: C2S_CHAT, channel: 'team', text: 'push B — they have the Lance' },
  { op: C2S_PING, seq: 65535, clientTime: 1234567.891 },
];

/** One of every server message. */
const S2C_SAMPLES: S2CMessage[] = [
  {
    op: S2C_WELCOME, protocol: PVP_PROTOCOL_VERSION, slot: 63, team: 2, token: 'resume-me', serverTime: 1_700_000_000_123.5,
    info: {
      name: 'Arbitration Window 7', mapId: 'sandglass', mode: 'cp5', players: 31, maxPlayers: 32, bots: 6, tickRate: 30, passworded: true,
      vehiclesEnabled: false, mutators: ['instagib', 'bot_backfill'], build: 'a1b2c3d',
    },
  },
  snapshot(3, 2),
  snapshot(0),
  { op: S2C_HIT_CONFIRM, seq: 31, victim: 12, source: 'harrow', zone: 'head', damage: 49, flags: PVP_HIT_FLAG.kill | PVP_HIT_FLAG.headshot },
  { op: S2C_DAMAGE_TAKEN, attacker: 5, source: 'vehicle_cannon', zone: 'torso', damage: 230, hp: 0, armor: 12, from: [40, 2, -8.5] },
  { op: S2C_DAMAGE_TAKEN, attacker: WIRE_NO_SLOT, source: 'fall', zone: 'limb', damage: 30, hp: 120, armor: 0, from: [0, 0, 0] },
  {
    op: S2C_KILL_FEED,
    kill: { killer: 4, victim: 63, assist: WIRE_NO_SLOT, source: 'tactical_nuke', zone: 'torso', flags: 129, pos: [10.25, 0, -3.5], dir: [0, -1, 0] },
  },
  {
    op: S2C_PICKUP_STATE,
    pickups: [
      { id: 0, kind: 'weapon', state: 'ready', weapon: 'awl', capsule: null, ammo: 10, timerMs: 0, pos: [0, 0, 0] },
      { id: 3, kind: 'orbital', state: 'telegraph', weapon: 'lance', capsule: null, ammo: 4, timerMs: 15000, pos: [5, 40, 5] },
      { id: 9, kind: 'capsule', state: 'respawning', weapon: null, capsule: 'overcharge', ammo: 0, timerMs: 90000, pos: [1, 2, 3] },
      { id: 40000, kind: 'dropped', state: 'ready', weapon: 'rocket', capsule: null, ammo: 2, timerMs: 20000, pos: [-7.5, 0.25, 9] },
    ],
  },
  { op: S2C_VEHICLE_EVENT, event: 'hijack', vehicle: 4, kind: 'aegis', team: 2, slot: 30, seat: 0, pos: [300, 2, -410.5], timerMs: 0 },
  { op: S2C_VEHICLE_EVENT, event: 'respawn_timer', vehicle: 9, kind: 'frame', team: 0, slot: WIRE_NO_SLOT, seat: 0, pos: [0, 0, 0], timerMs: 90000 },
  {
    op: S2C_OBJECTIVE_STATE,
    objectives: [
      { id: 2, kind: 'control_point', owner: 1, capturer: 2, progress: 1, contested: true, locked: false, carrier: WIRE_NO_SLOT, timerMs: 0, pos: [0, 0, 0] },
      { id: 0, kind: 'flag', owner: 2, capturer: 1, progress: 0, contested: false, locked: true, carrier: 11, timerMs: 12000, pos: [55.5, 3, -20] },
    ],
  },
  { op: S2C_STREAK_EVENT, event: 'called', streak: 'ac130', owner: 8, team: 1, id: 513, pos: [10, 0, 10], durationMs: 35000 },
  {
    op: S2C_MATCH_STATE, phase: 'live', mode: 'conquest', mapId: 'faultline', round: 2, scoreA: 412, scoreB: 398, scoreLimit: 500,
    timeLeftMs: 431000, winner: 0, winnerSlot: WIRE_NO_SLOT, mutators: ['no_streaks'],
  },
  {
    op: S2C_SCOREBOARD,
    rows: [
      { slot: 0, team: 1, name: 'KESTREL', kills: 24, deaths: 9, assists: 5, objective: 1200, score: 4100, streak: 6, pingMs: 38, bot: false, alive: true },
      { slot: 63, team: 2, name: 'BOT Clerk-63', kills: 0, deaths: 65535, assists: 0, objective: 0, score: 0, streak: 0, pingMs: 0, bot: true, alive: false },
    ],
  },
  {
    op: S2C_DEATH_CAM,
    info: {
      killer: 7, source: 'harrow', mods: ['harrowAcog', 'harrowAp', 'harrowMag'], killerHp: 61, killerArmor: 25, implants: ['bloodthirst', 'jumpJet'],
      brainChip: 'jammer', killerPos: [14.5, 6, -3.25], respawnMs: 3000,
      damage: [{ source: 'harrow', amount: 124, hits: 4 }, { source: 'grenade', amount: 26, hits: 1 }],
    },
  },
  {
    op: S2C_DEATH_CAM,
    info: { killer: WIRE_NO_SLOT, source: 'world', mods: [], killerHp: 0, killerArmor: 0, implants: [], brainChip: null, killerPos: [0, 0, 0], respawnMs: 5000, damage: [] },
  },
  {
    op: S2C_VOTE_STATE, vote: 2, open: true, timeLeftMs: 15000,
    options: [{ mapId: 'spindle', mode: 'ffa', votes: 12 }, { mapId: 'abattoir', mode: 'koth', votes: 3 }, { mapId: 'frontline', mode: 'conquest', votes: 17 }],
  },
  { op: S2C_CHAT, from: WIRE_NO_SLOT, channel: 'all', text: 'NOTICE OF SITE LIQUIDATION' },
  { op: S2C_PONG, seq: 9, clientTime: 1234567.891, serverTime: 1_700_000_000_500.25 },
  { op: S2C_ERROR, code: 'bad_password', message: 'The Council does not recognise that password.' },
  { op: S2C_WEAPON_KIT, slot: 63, guns: [
    { weapon: 'smg', mods: ['suppressor', 'smgMag'] }, { weapon: 'shotgun', mods: ['shotgunDot'] }, { weapon: 'rivet', mods: ['rivetLam'] },
  ] },
];

describe('opcodes', () => {
  it('has the fourteen client messages and the seventeen server messages', () => {
    expect(Object.keys(C2S_OPS)).toEqual([
      'HELLO', 'INPUT', 'FIRE', 'MELEE', 'RELOAD', 'GADGET', 'PICKUP_REQ', 'VEHICLE_REQ', 'STREAK_REQ', 'LOADOUT_SET', 'TEAM_REQ', 'VOTE', 'CHAT', 'PING',
    ]);
    expect(Object.keys(S2C_OPS)).toEqual([
      'WELCOME', 'SNAPSHOT', 'HIT_CONFIRM', 'DAMAGE_TAKEN', 'KILL_FEED', 'PICKUP_STATE', 'VEHICLE_EVENT', 'OBJECTIVE_STATE', 'STREAK_EVENT',
      'MATCH_STATE', 'SCOREBOARD', 'DEATH_CAM', 'VOTE_STATE', 'CHAT', 'PONG', 'ERROR', 'WEAPON_KIT',
    ]);
  });

  it('exports each as C2S_* and S2C_*, no two alike, clients below 64 and servers from 64', () => {
    const all = wire as unknown as Record<string, unknown>;
    for (const [name, op] of Object.entries(C2S_OPS)) {
      expect(all[`C2S_${name}`], name).toBe(op);
      expect(op, name).toBeGreaterThan(0);
      expect(op, name).toBeLessThan(64);
    }
    for (const [name, op] of Object.entries(S2C_OPS)) {
      expect(all[`S2C_${name}`], name).toBe(op);
      expect(op, name).toBeGreaterThanOrEqual(64);
      expect(op, name).toBeLessThan(128);
    }
    const ops = [...Object.values(C2S_OPS), ...Object.values(S2C_OPS)];
    expect(new Set(ops).size).toBe(31);
  });

  it('the samples below cover every one', () => {
    expect(new Set(C2S_SAMPLES.map(m => m.op))).toEqual(new Set(Object.values(C2S_OPS)));
    expect(new Set(S2C_SAMPLES.map(m => m.op))).toEqual(new Set(Object.values(S2C_OPS)));
  });
});

describe('the id tables', () => {
  it('give every weapon of the game one uint8, there and back', () => {
    const ids = Object.keys(WEAPONS) as WeaponId[];
    expect([...WIRE_WEAPONS].sort()).toEqual([...ids].sort());
    expect(new Set(WIRE_WEAPONS).size).toBe(WIRE_WEAPONS.length);
    expect(WIRE_WEAPONS.length).toBeLessThanOrEqual(WIRE_SOURCE_BASE);
    for (const id of ids) {
      const i = weaponToIndex(id);
      expect(Number.isInteger(i) && i >= 0 && i < 255, id).toBe(true);
      expect(weaponFromIndex(i), id).toBe(id);
    }
    expect(weaponToIndex(null)).toBe(255);
    expect(weaponToIndex('raygun' as WeaponId)).toBe(255);
    expect(weaponFromIndex(255)).toBeNull();
    expect(weaponFromIndex(200)).toBeNull();
  });

  it('are append-only: the indices already given out do not move', () => {
    // A new id goes on the end of its table and on the end of the list here. Changing a line above the end breaks old clients.
    expect(WIRE_WEAPONS.slice(0, 34)).toEqual([
      'smg', 'shotgun', 'rocket', 'autocannon', 'sword', 'judge', 'lance', 'buzzsaw', 'kiln', 'stakegun',
      'harrow', 'rivet', 'sabot', 'quiver', 'thresher', 'knife', 'crowbar', 'shovel', 'baton', 'piledriver',
      'metalstorm', 'deuce', 'ultramag', 'autoraffica', 'gimlet', 'awl', 'flail', 'mgl', 'satchel', 'howitzer',
      'billhook', 'bodkin', 'autoclave', 'gaff',
    ]);
    expect(WIRE_VEHICLES.slice(0, 14)).toEqual([
      'jackal', 'aegis', 'kestrel', 'viper', 'bastion', 'quad', 'moto', 'valkyrie', 'harrier', 'warthog', 'raptor', 'hornet', 'lancer', 'frame',
    ]);
    expect(WIRE_STREAKS.slice(0, 9)).toEqual([
      'recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke',
    ]);
    expect(WIRE_IMPLANTS.slice(0, 9)).toEqual(['bloodthirst', 'hellfire', 'berserk', 'butcher', 'chainReaction', 'chainStorm', 'skyfall', 'overdrive', 'jumpJet']);
    expect(WIRE_ERRORS.slice(0, 10)).toEqual([
      'bad_protocol', 'server_full', 'bad_password', 'kicked', 'banned', 'bad_message', 'rate_limited', 'shutdown', 'timeout', 'bad_name',
    ]);
    expect(WIRE_SOURCES[0]).toBe('grenade');
    expect(sourceToIndex('grenade')).toBe(128);
  });

  it('match the game\'s own lists', () => {
    expect([...WIRE_IMPLANTS].sort()).toEqual([...PVP_IMPLANT_ORDER].sort());
    expect(WIRE_VEHICLES.filter(v => v !== 'frame').sort()).toEqual([...DRIVE_VEHICLE_ORDER].sort());
    expect([...WIRE_STREAKS]).toEqual([...PVP_STREAK_ORDER]);
    expect([...WIRE_CAPSULES].sort()).toEqual(Object.keys(PVP_CAPSULES).sort());
    expect([...WIRE_BRAIN_CHIPS]).toEqual([...PVP_BRAIN_CHIP_ORDER]);
  });

  it('cannot name Focus or a time warp: there is no slow motion to send', () => {
    expect(WIRE_BRAIN_CHIPS as readonly string[]).not.toContain('focus');
    expect(WIRE_CAPSULES as readonly string[]).not.toContain('timeWarp');
  });

  it('give every damage source a uint8: weapons below 128, the rest from 128', () => {
    for (const id of WIRE_WEAPONS) {
      expect(sourceToIndex(id), id).toBe(weaponToIndex(id));
      expect(sourceFromIndex(sourceToIndex(id)), id).toBe(id);
    }
    WIRE_SOURCES.forEach((id, i) => {
      expect(sourceToIndex(id), id).toBe(WIRE_SOURCE_BASE + i);
      expect(sourceFromIndex(WIRE_SOURCE_BASE + i), id).toBe(id);
    });
    expect(WIRE_SOURCES.length).toBeLessThan(127);
    expect(sourceFromIndex(255)).toBeNull();
    expect(sourceFromIndex(100)).toBeNull();
    // Everything with a PVP damage row can be named as a cause.
    for (const id of Object.keys(PVP_WEAPON_STATS)) expect(sourceToIndex(id as WeaponId), id).not.toBe(255);
  });

  it('fatal errors are errors', () => {
    for (const code of WIRE_FATAL_ERRORS) expect(WIRE_ERRORS).toContain(code);
    expect(WIRE_FATAL_ERRORS).not.toContain('rate_limited');
    expect(WIRE_FATAL_ERRORS).not.toContain('timeout');
  });
});

describe('every message, there and back', () => {
  // A position moves at most half a centimetre, an angle at most 1/65536 of a turn, a share at most 1/255.
  const TOL = 0.0051;

  it.each(C2S_SAMPLES.map(m => [Object.keys(C2S_OPS).find(k => C2S_OPS[k as keyof typeof C2S_OPS] === m.op)!, m] as const))('C2S %s', (_name, msg) => {
    const frame = encodeC2S(msg);
    expect(frame).toBeInstanceOf(Uint8Array);
    expect(frame[0]).toBe(msg.op);
    expect(peekOp(frame)).toBe(msg.op);
    const back = decodeC2S(frame);
    expect(back).not.toBeNull();
    close(back, JSON.parse(JSON.stringify(msg)) as unknown, TOL);
    // And once more: what came back encodes to the same bytes.
    expect([...encodeC2S(back!)]).toEqual([...frame]);
  });

  it.each(S2C_SAMPLES.map(m => [Object.keys(S2C_OPS).find(k => S2C_OPS[k as keyof typeof S2C_OPS] === m.op)!, m] as const))('S2C %s', (_name, msg) => {
    const frame = encodeS2C(msg);
    expect(frame[0]).toBe(msg.op);
    const back = decodeS2C(frame);
    expect(back).not.toBeNull();
    close(back, JSON.parse(JSON.stringify(msg)) as unknown, TOL);
    expect([...encodeS2C(back!)]).toEqual([...frame]);
  });

  it('a client frame is not a server frame, and the other way round', () => {
    for (const m of C2S_SAMPLES) expect(decodeS2C(encodeC2S(m))).toBeNull();
    for (const m of S2C_SAMPLES) expect(decodeC2S(encodeS2C(m))).toBeNull();
  });

  it('reads an ArrayBuffer, a Uint8Array, and a view into the middle of a larger buffer', () => {
    const frame = encodeS2C(S2C_SAMPLES[1]!);
    const big = new Uint8Array(frame.byteLength + 20);
    big.set(frame, 7);
    const a = decodeS2C(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength));
    const b = decodeS2C(big.subarray(7, 7 + frame.byteLength));
    const c = decodeS2C(new DataView(big.buffer, 7, frame.byteLength));
    expect(a).toEqual(decodeS2C(frame));
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('an encode does not share memory with the next one', () => {
    const first = encodeC2S(C2S_SAMPLES[0]!);
    const copy = [...first];
    encodeS2C(snapshot(64, 20));
    encodeC2S(C2S_SAMPLES[2]!);
    expect([...first]).toEqual(copy);
  });

  it('carries a float32 direction exactly: the round goes where the crosshair was', () => {
    const dir: [number, number, number] = [Math.fround(0.6123724), Math.fround(-0.3535534), Math.fround(0.7071068)];
    const back = decodeC2S(encodeC2S({ op: C2S_FIRE, seq: 1, tick: 1, weaponId: 'awl', origin: [0, 0, 0], dir, pelletSeed: 0, alt: false, charge: 0 }));
    expect(back).toMatchObject({ dir });
  });

  it('a loadout arrives as the loadout that was sent', () => {
    for (const [i, preset] of PVP_PRESETS.entries()) {
      const back = decodeC2S(encodeC2S({ op: C2S_LOADOUT_SET, preset: i, loadout: preset }));
      expect(back).toEqual({ op: C2S_LOADOUT_SET, preset: i, loadout: preset });
      const check = validateLoadout((back as { loadout: unknown }).loadout);
      expect(check.issues, preset.name).toEqual([]);
      expect(check.loadout, preset.name).toEqual(preset);
    }
  });

  it('a loadout that is too large is refused, not cut', () => {
    const huge = { ...PVP_PRESETS[0], rifleMods: Array.from({ length: 2000 }, () => 'suppressor') };
    expect(() => encodeC2S({ op: C2S_LOADOUT_SET, preset: 0, loadout: huge })).toThrow(/loadout/);
  });

  it('whatever a hostile loadout frame holds, it decodes to data and validateLoadout makes it legal', () => {
    for (const evil of [null, 7, 'x', [], { rifle: 'lance', brainChip: 'focus', implants: ['slowmo'] }, { __proto__: { rifle: 'flail' } }]) {
      const back = decodeC2S(encodeC2S({ op: C2S_LOADOUT_SET, preset: 0, loadout: evil }));
      expect(back).not.toBeNull();
      const { loadout } = validateLoadout((back as { loadout: unknown }).loadout);
      expect(loadout.brainChip).not.toBe('focus');
      expect(validateLoadout(loadout).issues).toEqual([]);
    }
  });
});

describe('64 slots', () => {
  it('names the same number as the game', () => {
    expect(WIRE_MAX_SLOTS).toBe(64);
    expect(PVP_MAX_SLOTS).toBe(WIRE_MAX_SLOTS);
    expect(PVP_NO_SLOT).toBe(WIRE_NO_SLOT);
  });

  it('carries every slot from 0 to 63', () => {
    const snap = snapshot(64);
    const back = decodeS2C(encodeS2C(snap)) as S2CSnapshot;
    expect(back.players.map(p => p.slot)).toEqual(Array.from({ length: 64 }, (_, i) => i));
    for (let slot = 0; slot < 64; slot++) {
      const welcome = { ...(S2C_SAMPLES[0] as Extract<S2CMessage, { op: typeof S2C_WELCOME }>), slot };
      expect(decodeS2C(encodeS2C(welcome))).toMatchObject({ slot });
    }
  });

  it('refuses to send slot 64, a negative slot or half a slot', () => {
    for (const slot of [64, 255, -1, 1.5, NaN]) {
      expect(() => encodeS2C({ ...snapshot(0), players: [player(0, { slot })] }), String(slot)).toThrow(RangeError);
    }
    expect(() => encodeS2C({ ...snapshot(0), players: Array.from({ length: 65 }, (_, i) => player(i % 64)) })).toThrow(RangeError);
    // A vehicle's id is 0..127, so a player's int8 can always name it.
    expect(() => encodeS2C({ ...snapshot(0), vehicles: [vehicle(128)] })).toThrow(/vehicle id 128/);
    expect(decodeS2C(encodeS2C({ ...snapshot(0), vehicles: [vehicle(127)] }))).toMatchObject({ vehicles: [{ id: 127 }] });
  });

  it('refuses to read slot 64', () => {
    const frame = encodeS2C(snapshot(2));
    frame[SNAPSHOT_HEADER_BYTES + PLAYER_RECORD_BYTES] = 64;
    expect(decodeS2C(frame)).toBeNull();
    frame[SNAPSHOT_HEADER_BYTES + PLAYER_RECORD_BYTES] = 63;
    expect(decodeS2C(frame)).not.toBeNull();
  });

  it('lets "nobody" stand where a killer or an assist goes, and nowhere else', () => {
    const kill = S2C_SAMPLES.find(m => m.op === S2C_KILL_FEED) as Extract<S2CMessage, { op: typeof S2C_KILL_FEED }>;
    expect(decodeS2C(encodeS2C({ ...kill, kill: { ...kill.kill, killer: WIRE_NO_SLOT } }))).toMatchObject({ kill: { killer: 255 } });
    expect(() => encodeS2C({ ...kill, kill: { ...kill.kill, victim: WIRE_NO_SLOT } })).toThrow(RangeError);
    expect(() => encodeS2C({ ...kill, kill: { ...kill.kill, killer: 100 } })).toThrow(RangeError);
  });
});

describe('the size of a snapshot', () => {
  it('32 players fit in 1,100 bytes: under 22 KB/s at 20 snapshots a second', () => {
    const frame = encodeS2C(snapshot(32));
    expect(frame.byteLength).toBe(911);
    expect(frame.byteLength).toBeLessThanOrEqual(1100);
    expect(frame.byteLength * 20).toBeLessThan(22_000);
    expect(snapshotBytes(32)).toBe(frame.byteLength);
  });

  it('is a 15 byte header, 28 bytes a player and 33 a vehicle', () => {
    expect(SNAPSHOT_HEADER_BYTES).toBe(15);
    expect(PLAYER_RECORD_BYTES).toBe(28);
    expect(VEHICLE_RECORD_BYTES).toBe(33);
    for (const [players, vehicles] of [[0, 0], [1, 0], [12, 0], [32, 0], [64, 0], [24, 10], [64, 128]] as const) {
      expect(encodeS2C(snapshot(players, vehicles)).byteLength, `${players}p ${vehicles}v`).toBe(snapshotBytes(players, vehicles));
    }
    expect(encodeS2C(snapshot(64)).byteLength).toBe(1807);
  });

  it('a 12 player infantry match at 30 a second is about 10 KB/s', () => {
    expect(snapshotBytes(12) * 30).toBeLessThan(11_000);
  });
});

describe('how far the packing moves a number', () => {
  it('a position by half a centimetre at most, anywhere on a 900 m map and 3 km up', () => {
    for (const pos of [[0, 0, 0], [449.994, 2999.996, -349.994], [-0.004, 0.004, 0.0049], [12.345, -6.789, 1000.001]] as [number, number, number][]) {
      const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { pos })] })) as S2CSnapshot).players[0]!;
      for (let i = 0; i < 3; i++) expect(Math.abs(back.pos[i]! - pos[i]!), `${pos[i]}`).toBeLessThanOrEqual(0.005 + 1e-9);
    }
  });

  it('a velocity by 1 cm/s at most, up to a jet\'s 600 m/s', () => {
    for (const vel of [[0, 0, 0], [34.017, -9.81, 0.009], [600, -600, 123.456]] as [number, number, number][]) {
      const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { vel })] })) as S2CSnapshot).players[0]!;
      for (let i = 0; i < 3; i++) expect(Math.abs(back.vel[i]! - vel[i]!)).toBeLessThanOrEqual(0.01 + 1e-9);
    }
  });

  it('a yaw by a ten-thousandth of a radian, whichever way round it was given', () => {
    for (const yaw of [0, 1, Math.PI, TAU - 0.00001, -1, 7, -13.5, 100 * TAU + 0.5]) {
      const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { yaw })] })) as S2CSnapshot).players[0]!.yaw;
      expect(back).toBeGreaterThanOrEqual(0);
      expect(back).toBeLessThan(TAU);
      const diff = Math.atan2(Math.sin(back - yaw), Math.cos(back - yaw));
      expect(Math.abs(diff), `${yaw}`).toBeLessThanOrEqual(TAU / 65536);
    }
  });

  it('a pitch by a twenty-thousandth of a radian, straight up and straight down included', () => {
    for (const pitch of [0, 0.5, -0.5, Math.PI / 2, -Math.PI / 2, 1.2345]) {
      const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { pitch })] })) as S2CSnapshot).players[0]!.pitch;
      expect(Math.abs(back - pitch), `${pitch}`).toBeLessThanOrEqual(Math.PI / 65535);
    }
    const over = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { pitch: 9 })] })) as S2CSnapshot).players[0]!.pitch;
    expect(over).toBeCloseTo(Math.PI / 2, 6);
  });

  it('clamps what does not fit and sends nonsense as zero, rather than wrapping round', () => {
    const wild = player(0, { pos: [1e9, -1e9, NaN], vel: [1e6, -Infinity, NaN], hp: 9999, armor: -5, flags: 0x1ffff, vehicleSlot: 500 });
    const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [wild] })) as S2CSnapshot).players[0]!;
    expect(back.pos).toEqual([83886.07, -83886.07, 0]);
    expect(back.vel[0]).toBeCloseTo(655.34, 2);
    expect(back.vel[1]).toBe(0);
    expect(back.vel[2]).toBe(0);
    expect(back.hp).toBe(255);
    expect(back.armor).toBe(0);
    expect(back.flags).toBe(0xffff);
    expect(back.vehicleSlot).toBe(127);
  });

  it('health to 250 and armor to 100 survive whole', () => {
    for (const hp of [0, 1, 150, 250]) {
      const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(0, { hp, armor: 100 })] })) as S2CSnapshot).players[0]!;
      expect(back.hp).toBe(hp);
      expect(back.armor).toBe(100);
    }
  });

  it('a player in a vehicle keeps the vehicle and the seat; one with no gun keeps none', () => {
    const back = (decodeS2C(encodeS2C({ ...snapshot(0), players: [player(5, { vehicleSlot: 12, vehicleSeat: 3, weaponId: null })] })) as S2CSnapshot).players[0]!;
    expect(back).toMatchObject({ vehicleSlot: 12, vehicleSeat: 3, weaponId: null });
  });

  it('a vehicle\'s rotation comes back a unit quaternion within a ten-thousandth', () => {
    const q: [number, number, number, number] = [0.1825742, 0.3651484, 0.5477226, 0.7302967];
    const back = (decodeS2C(encodeS2C({ ...snapshot(0), vehicles: [vehicle(1, { quat: q, hp: 4800 })] })) as S2CSnapshot).vehicles[0]!;
    for (let i = 0; i < 4; i++) expect(Math.abs(back.quat[i]! - q[i]!)).toBeLessThan(1e-4);
    expect(Math.hypot(...back.quat)).toBeCloseTo(1, 3);
    expect(back.hp).toBe(4800);
    // One that is not a rotation at all is sent as "no rotation".
    const none = (decodeS2C(encodeS2C({ ...snapshot(0), vehicles: [vehicle(1, { quat: [0, 0, 0, 0] })] })) as S2CSnapshot).vehicles[0]!;
    expect(none.quat).toEqual([0, 0, 0, 1]);
  });
});

describe('decodeSnapshot', () => {
  it('reads what decodeS2C reads', () => {
    const frame = encodeS2C(snapshot(20, 4));
    expect(decodeSnapshot(frame)).toEqual(decodeS2C(frame));
    expect(decodeSnapshot(encodeS2C(S2C_SAMPLES[0]!))).toBeNull();
    expect(decodeSnapshot(frame.subarray(0, frame.byteLength - 1))).toBeNull();
    expect(decodeSnapshot('snapshot')).toBeNull();
  });

  it('carries each strike, clears a reused record and refuses a guard as an attack', () => {
    const snap = snapshot(4);
    const kinds = ['light', 'heavy', 'lunge', 'kick'] as const;
    snap.players.forEach((p, i) => { p.meleeKind = kinds[i]; p.meleeSeq = (254 + i) & 255; });
    const bytes = encodeS2C(snap);
    const back = decodeSnapshot(bytes)!;
    back.players.forEach((p, i) => expect(p).toMatchObject({ meleeKind: kinds[i], meleeSeq: (254 + i) & 255 }));
    decodeSnapshot(encodeS2C(snapshot(4)), back);
    expect(back.players.every(p => p.meleeKind === undefined && p.meleeSeq === undefined)).toBe(true);
    expect(bytes.byteLength).toBe(snapshotBytes(4));
    bytes[SNAPSHOT_HEADER_BYTES + 7] = 250; // -6 would be a guard, never a strike.
    expect(decodeSnapshot(bytes)).toBeNull();
  });

  it('fills the same snapshot again, reusing its player records', () => {
    const into = decodeSnapshot(encodeS2C(snapshot(8)))!;
    const records = [...into.players];
    const positions = into.players.map(p => p.pos);
    const next = snapshot(6);
    next.tick = 500;
    next.players[2]!.pos = [9, 9, 9];
    const again = decodeSnapshot(encodeS2C(next), into)!;
    expect(again).toBe(into);
    expect(again.tick).toBe(500);
    expect(again.players).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      expect(again.players[i]).toBe(records[i]);
      expect(again.players[i]!.pos).toBe(positions[i]);
    }
    expect(again.players[2]!.pos).toEqual([9, 9, 9]);
    // And grows again when there are more.
    expect(decodeSnapshot(encodeS2C(snapshot(32)), into)!.players).toHaveLength(32);
    expect(into).toEqual(decodeS2C(encodeS2C(snapshot(32))));
  });
});

describe('strings', () => {
  it('cuts a long one at a whole character', () => {
    const name = '火'.repeat(40);
    const back = decodeC2S(encodeC2S({ op: C2S_HELLO, protocol: 1, name, build: '', password: '', token: '' })) as { name: string };
    // 32 bytes hold ten of a three-byte character, never ten and two thirds.
    expect(back.name).toBe('火'.repeat(10));
    const emoji = decodeC2S(encodeC2S({ op: C2S_CHAT, channel: 'all', text: '💀'.repeat(100) })) as { text: string };
    expect(emoji.text).toBe('💀'.repeat(WIRE_LIMITS.chat / 4));
  });

  it('refuses bytes that are not UTF-8', () => {
    const frame = encodeC2S({ op: C2S_CHAT, channel: 'all', text: 'abcd' });
    frame[frame.byteLength - 2] = 0xff;
    expect(decodeC2S(frame)).toBeNull();
  });

  it('refuses a length that runs past the frame or past the limit', () => {
    const frame = encodeC2S({ op: C2S_CHAT, channel: 'all', text: 'abcd' });
    frame[2] = 200;
    expect(decodeC2S(frame)).toBeNull();
    const long = new Uint8Array(3 + 250);
    long.set([C2S_CHAT, 0, 250]);
    long.fill(65, 3);
    expect(decodeC2S(long)).toBeNull();
  });
});

describe('a frame that is not one of ours', () => {
  it('is null: nothing, not bytes, an unknown opcode', () => {
    for (const junk of [undefined, null, '', 'hello', 7, {}, [1, 2, 3], new Uint8Array(0), new ArrayBuffer(0)]) {
      expect(decodeC2S(junk)).toBeNull();
      expect(decodeS2C(junk)).toBeNull();
      expect(peekOp(junk)).toBe(-1);
    }
    for (const op of [0, 15, 40, 63, 81, 127, 128, 255]) {
      expect(decodeC2S(new Uint8Array([op, 0, 0, 0, 0])), `${op}`).toBeNull();
      expect(decodeS2C(new Uint8Array([op, 0, 0, 0, 0])), `${op}`).toBeNull();
    }
  });

  it('is null when it is cut short anywhere, or has a byte too many', () => {
    for (const msg of C2S_SAMPLES) {
      const frame = encodeC2S(msg);
      for (let cut = 0; cut < frame.byteLength; cut++) expect(decodeC2S(frame.subarray(0, cut)), `op ${msg.op} cut at ${cut}`).toBeNull();
      const extra = new Uint8Array(frame.byteLength + 1);
      extra.set(frame);
      expect(decodeC2S(extra), `op ${msg.op} with a byte too many`).toBeNull();
    }
    for (const msg of S2C_SAMPLES) {
      const frame = encodeS2C(msg);
      for (let cut = 0; cut < frame.byteLength; cut++) expect(decodeS2C(frame.subarray(0, cut)), `op ${msg.op} cut at ${cut}`).toBeNull();
      const extra = new Uint8Array(frame.byteLength + 1);
      extra.set(frame);
      expect(decodeS2C(extra), `op ${msg.op} with a byte too many`).toBeNull();
    }
  });

  it('is null when a number in it is not a number, or a place is off the map', () => {
    const fire = encodeC2S(C2S_SAMPLES.find(m => m.op === C2S_FIRE)!);
    const view = new DataView(fire.buffer, fire.byteOffset, fire.byteLength);
    // origin starts after op, seq, tick and the weapon: 1 + 4 + 4 + 1.
    for (const poison of [NaN, Infinity, -Infinity, 1e9]) {
      const frame = fire.slice();
      new DataView(frame.buffer).setFloat32(10, poison, true);
      expect(decodeC2S(frame), String(poison)).toBeNull();
    }
    // A direction longer than 1 is not a direction.
    const frame = fire.slice();
    new DataView(frame.buffer).setFloat32(22, 5, true);
    expect(decodeC2S(frame)).toBeNull();
    expect(view.getFloat32(10, true)).toBe(1.5);
    const ping = encodeC2S({ op: C2S_PING, seq: 1, clientTime: 5 });
    new DataView(ping.buffer).setFloat64(3, NaN, true);
    expect(decodeC2S(ping)).toBeNull();
  });

  it('is null when an id in it is past the end of its table', () => {
    const reload = encodeC2S({ op: C2S_RELOAD, weaponId: 'smg' });
    reload[1] = WIRE_WEAPONS.length;
    expect(decodeC2S(reload)).toBeNull();
    reload[1] = 255;
    expect(decodeC2S(reload)).toBeNull();
    const team = encodeC2S({ op: C2S_TEAM_REQ, team: 1 });
    team[1] = 3;
    expect(decodeC2S(team)).toBeNull();
    const error = encodeS2C({ op: S2C_ERROR, code: 'kicked', message: '' });
    error[1] = WIRE_ERRORS.length;
    expect(decodeS2C(error)).toBeNull();
    const snap = encodeS2C(snapshot(1));
    snap[SNAPSHOT_HEADER_BYTES + 1] = 3;
    expect(decodeS2C(snap), 'team 3').toBeNull();
    const count = encodeS2C(snapshot(1));
    count[13] = 2;
    expect(decodeS2C(count), 'a count that does not match the length').toBeNull();
  });

  it('refuses a message it cannot write, by name', () => {
    expect(() => encodeC2S({ op: C2S_RELOAD, weaponId: 'raygun' as WeaponId })).toThrow(/unknown weapon 'raygun'/);
    expect(() => encodeC2S({ op: C2S_STREAK_REQ, streak: 'blackSun' as never, target: [0, 0, 0], yaw: 0 })).toThrow(/unknown streak/);
    expect(() => encodeC2S({ op: C2S_TEAM_REQ, team: 3 as never })).toThrow(RangeError);
    expect(() => encodeC2S({ op: 99 } as never)).toThrow(/unknown client opcode 99/);
    expect(() => encodeS2C({ op: 3 } as never)).toThrow(/unknown server opcode 3/);
    expect(() => encodeS2C({ op: S2C_ERROR, code: 'nope' as never, message: '' })).toThrow(/unknown error code/);
  });

  it('never throws, whatever the bytes: forty thousand random frames', () => {
    let decoded = 0;
    for (let i = 0; i < 20_000; i++) {
      const length = 1 + Math.floor(Math.random() * 96);
      const junk = new Uint8Array(length);
      for (let b = 0; b < length; b++) junk[b] = Math.floor(Math.random() * 256);
      // Half of them start with a real opcode, so the decoders get past the first byte.
      const c = junk.slice();
      c[0] = 1 + (i % 14);
      const s = junk.slice();
      s[0] = 64 + (i % 17);
      for (const frame of [c, s]) {
        const a = decodeC2S(frame);
        const b = decodeS2C(frame);
        if (a) { decoded++; expect([...encodeC2S(a)].length).toBeGreaterThan(0); }
        if (b) { decoded++; expect(typeof b.op).toBe('number'); }
      }
    }
    // Some short messages are valid by chance (a VOTE is any three bytes): they decode, and they re-encode.
    expect(decoded).toBeGreaterThan(0);
  });

  it('a real message with one byte flipped is null or a well formed message, never an exception', () => {
    for (const msg of S2C_SAMPLES) {
      const frame = encodeS2C(msg);
      for (let at = 0; at < frame.byteLength; at++) {
        const hit = frame.slice();
        hit[at] = hit[at]! ^ (1 << (at % 8));
        const back = decodeS2C(hit);
        if (back) expect(() => encodeS2C(back), `op ${msg.op} byte ${at}`).not.toThrow();
      }
    }
  });
});

describe('the file itself', () => {
  it('imports nothing but types: no dependency reaches the server through it', () => {
    const source = readFileSync(fileURLToPath(new URL('../pvpWire.ts', import.meta.url)), 'utf8');
    const imports = source.match(/^import .*$/gm) ?? [];
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line, line).toMatch(/^import type /);
    expect(source).not.toMatch(/\brequire\(/);
  });

  it('hands every sample to the right typed handler', () => {
    const seen: number[] = [];
    for (const msg of S2C_SAMPLES.map(m => decodeS2C(encodeS2C(m))!)) {
      switch (msg.op) {
        case S2C_WELCOME: expect(msg.info.maxPlayers).toBe(32); break;
        case S2C_SNAPSHOT: expect(Array.isArray(msg.players)).toBe(true); break;
        case S2C_HIT_CONFIRM: expect(msg.source).toBe('harrow'); break;
        case S2C_DAMAGE_TAKEN: expect(msg.from).toHaveLength(3); break;
        case S2C_KILL_FEED: expect(msg.kill.victim).toBe(63); break;
        case S2C_PICKUP_STATE: expect(msg.pickups).toHaveLength(4); break;
        case S2C_VEHICLE_EVENT: expect(typeof msg.kind).toBe('string'); break;
        case S2C_OBJECTIVE_STATE: expect(msg.objectives[1]!.carrier).toBe(11); break;
        case S2C_STREAK_EVENT: expect(msg.streak).toBe('ac130'); break;
        case S2C_MATCH_STATE: expect(msg.mutators).toEqual(['no_streaks']); break;
        case S2C_SCOREBOARD: expect(msg.rows[0]!.name).toBe('KESTREL'); break;
        case S2C_DEATH_CAM: expect(Array.isArray(msg.info.mods)).toBe(true); break;
        case S2C_VOTE_STATE: expect(msg.options).toHaveLength(3); break;
        case S2C_CHAT: expect(msg.from).toBe(255); break;
        case S2C_PONG: expect(msg.serverTime).toBe(1_700_000_000_500.25); break;
        case S2C_ERROR: expect(msg.code).toBe('bad_password'); break;
        case S2C_WEAPON_KIT: expect(msg.guns[1]!.mods).toEqual(['shotgunDot']); break;
      }
      seen.push(msg.op);
    }
    expect(new Set(seen).size).toBe(17);
    // The unused client opcodes above are imported so that a rename breaks this file.
    expect([C2S_GADGET, C2S_INPUT, C2S_MELEE, C2S_PICKUP_REQ, C2S_VEHICLE_REQ, C2S_VOTE].every(Number.isInteger)).toBe(true);
  });
});

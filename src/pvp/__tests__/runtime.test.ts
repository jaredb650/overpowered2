/**
 * ARBITRATION (PVP), the client's runtime: the other players on screen and what a shot hits on them (hitboxes.ts), pads and
 * objectives (pickups.ts), the HUD (hud.ts), vehicles (vehicles.ts), streaks and brain chips (streaks.ts), the session
 * (client.ts) and the eight-player Quick Host it can run against (p2pHost.ts).
 *
 * Vitest runs in Node here and the repository has no DOM library, so the HUD is drawn into the small stand-in below: the
 * part of a DOM that hud.ts uses. three.js builds its scenes without a canvas; nothing here needs one.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/math';
import { Hub } from '../../net/fakeHub';
import {
  C2S_FIRE, C2S_INPUT, C2S_VEHICLE_REQ, C2S_VOTE, PVP_BUTTON, S2C_HIT_CONFIRM, S2C_MATCH_STATE, S2C_PICKUP_STATE, S2C_SNAPSHOT, S2C_VOTE_STATE, WIRE_BRAIN_CHIPS, WIRE_CAPSULES, WIRE_NO_SLOT,
  type C2SMessage, type S2CMatchState, type S2CMessage, type S2CSnapshot,
} from '../../net/pvpWire';
import { PVP_BRAIN_CHIPS, PVP_DISABLED_FEATURES, PVP_PLAYER_MAX_HP, PVP_STRAFE_RUNS, PVP_ZERO_SLOWMO, pvpModdedStats } from '../balance';
import { PvpSession, pvpLocalFlags, type PvpEngineBridge, type PvpLocalState } from '../client';
import {
  PVP_EXTRAP_MAX_MS, PVP_INTERP_DELAY_MS, PVP_MUZZLE_LIGHTS, PVP_TEAM_LOOK, PoseTrack, RemotePlayerManager, intersectPlayerHitbox, pvpPelletDirs, weaponShapeOf,
  type PvpBodyHit, type PvpDeathBurst, type SampledPose,
} from '../hitboxes';
import { PVP_BRAIN_CHIP_LABEL, PVP_HUD_FALLBACK_CSS, PvpHud } from '../hud';
import { PVP_PRESETS, clonePvpLoadout, validateLoadout } from '../loadout';
import { PVP_P2P_MAX_PLAYERS, PvpMatchAuthority, PvpP2pClient, PvpP2pHost, createMemoryPipePair } from '../p2pHost';
import { PvpPickupVisuals } from '../pickups';
import { PVP_TIME_SCALE, PvpStreakFx, assertPvpRealTime, enforcePvpRealTime } from '../streaks';
import {
  PVP_KILL_FLAG, PVP_NO_SLOT, PVP_PLAYER_FLAG, PVP_VEHICLE_FLAG, type PvpCapsuleKind, type PvpDeathCamInfo, type PvpKillEvent, type PvpMapLayout, type PvpModeId,
  type PvpObjectiveState, type PvpPickupState, type PvpPlayerSnapshot, type PvpScoreboardRow, type PvpTeam, type Vec3,
} from '../types';
import { PvpVehicleReplicas, vehiclePromptFor } from '../vehicles';

// ---------------------------------------------------------------------------------------------
// A map of our own: every kind of thing a layout can hold, where a test can find it
// ---------------------------------------------------------------------------------------------

const CP: Vec3[] = [[40, 0, 20], [40, 0, 8], [40, 0, -5], [40, 0, -18], [40, 0, -30]];
const ARENA: PvpMapLayout = {
  mapId: 'test_arena',
  archetype: 'tactical',
  recommendedModes: ['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish'],
  maxPlayers: 8,
  vehiclesEnabled: false,
  spawnsA: [{ pos: [0, 0, 0], yaw: 0 }],
  spawnsB: [{ pos: [0, 0, -10], yaw: Math.PI }],
  spawnsFfa: [{ pos: [0, 0, 0], yaw: 0 }, { pos: [0, 0, -10], yaw: Math.PI }, { pos: [14, 0, -5], yaw: 0 }, { pos: [-14, 0, -5], yaw: 0 }],
  controlPoints: CP.map((pos, i) => ({
    id: 'abcde'[i], name: `POINT ${'ABCDE'[i]}`, pos, radius: 3, height: 4, initialOwner: (i === 0 ? 1 : i === 4 ? 2 : 0) as PvpTeam, captureSeconds: 2, order: i,
    stage: i < 2 ? 1 : i < 4 ? 2 : 3,
  })),
  latticeEdges: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']],
  flagSpawns: { a: [30, 0, 0], b: [30, 0, -40] },
  bombSites: [{ id: 'A', pos: [-30, 0, 0], radius: 3 }, { id: 'B', pos: [-30, 0, -20], radius: 3 }],
  weaponPickups: [
    { id: 't1', pos: [5, 0, 0], tier: 1, weapon: 'awl' },
    { id: 't2', pos: [8, 0, 6], tier: 2, weapon: 'rocket' },
    { id: 't3', pos: [12, 0, -5], tier: 3, weapon: 'lance' },
  ],
  capsules: (['health', 'armor', 'ammo', 'overcharge', 'speed'] as const).map((kind, i) => ({ id: `cap_${kind}`, pos: [-6 - i * 3, 0, 6] as Vec3, kind })),
  jumpPads: [{ id: 'jp', pos: [0, 0, 20], radius: 2, velocity: [0, 18, -6] }],
  orbitalDropZones: [[12, 0, -5]],
};

const F = PVP_PLAYER_FLAG;
const DT = 1 / 30;

function player(slot: number, team: PvpTeam, pos: [number, number, number], over: Partial<PvpPlayerSnapshot> = {}): PvpPlayerSnapshot {
  return { slot, team, pos, vel: [0, 0, 0], yaw: 0, pitch: 0, hp: 150, armor: 0, flags: F.alive, weaponId: 'smg', vehicleSlot: -1, vehicleSeat: 0, ...over };
}
function snapshot(tick: number, timeMs: number, players: PvpPlayerSnapshot[]): S2CSnapshot {
  return { op: S2C_SNAPSHOT, tick, timeMs, ackSeq: 0, players, vehicles: [] };
}
const count = (root: THREE.Object3D, test: (o: THREE.Object3D) => boolean): number => {
  let n = 0;
  root.traverse(o => { if (test(o)) n++; });
  return n;
};

// ---------------------------------------------------------------------------------------------
// The other players
// ---------------------------------------------------------------------------------------------

describe('RemotePlayerManager (hitboxes.ts)', () => {
  it('maps the Tacker to the pistol silhouette for other PvP players', () => {
    expect(weaponShapeOf('tacker')).toBe('pistol');
  });

  it('draws a body between two snapshots, 100 ms behind the newest', () => {
    const scene = new THREE.Scene();
    const m = new RemotePlayerManager(scene, { localSlot: 0 });
    m.setLocal(0, 1, false);
    m.applySnapshot(snapshot(1, 1000, [player(5, 2, [0, 0, 0], { vel: [100, 0, 0] })]));
    m.applySnapshot(snapshot(4, 1100, [player(5, 2, [10, 0, 0], { vel: [100, 0, 0], yaw: 1 })]));
    m.setServerTime(1000 + PVP_INTERP_DELAY_MS + 50);
    m.update(0);
    const p = m.get(5)!;
    expect(p.visible).toBe(true);
    // The moment drawn is 1050: half way from the first snapshot to the second.
    expect(p.position.x).toBeCloseTo(5, 3);
    expect(p.yaw).toBeCloseTo(0.5, 3);
    m.dispose();
  });

  it('runs on past the newest snapshot for 80 ms at most, then waits', () => {
    const m = new RemotePlayerManager(new THREE.Scene(), { localSlot: 0 });
    m.applySnapshot(snapshot(1, 1000, [player(5, 2, [0, 0, 0], { vel: [10, 0, 0] })]));
    m.setServerTime(1000 + PVP_INTERP_DELAY_MS + 40);
    m.update(0);
    expect(m.get(5)!.position.x).toBeCloseTo(0.4, 3);
    // Two seconds with no word: it has gone 80 ms further and stopped there.
    m.setServerTime(1000 + PVP_INTERP_DELAY_MS + 2000);
    m.update(0);
    expect(m.get(5)!.position.x).toBeCloseTo(10 * (PVP_EXTRAP_MAX_MS / 1000), 3);
    m.dispose();
  });

  it('does not slide a body from where it died to where it spawned', () => {
    const track = new PoseTrack();
    const out: SampledPose = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, flags: 0, extrapolatedMs: 0 };
    track.push(1000, player(1, 1, [0, 0, 0]));
    track.push(1100, player(1, 1, [80, 0, 0]));
    expect(track.sample(1040, out)).toBe(true);
    expect(out.x).toBe(0);
    track.sample(1060, out);
    expect(out.x).toBe(80);
  });

  it('tells a head from a torso from a limb, on the body as drawn', () => {
    const m = new RemotePlayerManager(new THREE.Scene(), { localSlot: 0 });
    m.setLocal(0, 1, false);
    m.applySnapshot(snapshot(1, 1000, [player(7, 2, [0, 0, -10], { yaw: Math.PI })]));
    m.setServerTime(1000 + PVP_INTERP_DELAY_MS);
    m.update(0);
    const from = new THREE.Vector3(0, 1.62, 0);
    const at = (x: number, y: number) => new THREE.Vector3(x, y - 1.62, -10).normalize();
    const head = m.raycastRemotePlayers(from, at(0, 1.6), 100, 1, false)!;
    expect(head.slot).toBe(7);
    expect(head.zone).toBe('head');
    expect(head.dist).toBeGreaterThan(9.5);
    expect(head.dist).toBeLessThan(10.1);
    expect(head.point.z).toBeCloseTo(-10, 0);
    expect(m.raycastRemotePlayers(from, at(0, 1.15), 100, 1, false)!.zone).toBe('torso');
    expect(m.raycastRemotePlayers(from, at(0.14, 0.4), 100, 1, false)!.zone).toBe('limb');
    // Over the head, wide of the shoulder, short of them: nothing.
    expect(m.raycastRemotePlayers(from, at(0, 2.2), 100, 1, false)).toBeNull();
    expect(m.raycastRemotePlayers(from, at(1.2, 1.2), 100, 1, false)).toBeNull();
    expect(m.raycastRemotePlayers(from, at(0, 1.15), 5, 1, false)).toBeNull();
    m.dispose();
  });

  it('passes a shot through a teammate, except in a free-for-all', () => {
    const m = new RemotePlayerManager(new THREE.Scene(), { localSlot: 0 });
    m.setLocal(0, 1, false);
    m.applySnapshot(snapshot(1, 1000, [player(3, 1, [0, 0, -5]), player(4, 2, [0, 0, -12])]));
    m.setServerTime(1100);
    m.update(0);
    const from = new THREE.Vector3(0, 1.3, 0), dir = new THREE.Vector3(0, 0, -1);
    expect(m.raycastRemotePlayers(from, dir, 100, 1, false)!.slot).toBe(4);
    expect(m.raycastRemotePlayers(from, dir, 100, 1, true)!.slot).toBe(3);
    m.dispose();
  });

  it('a crouch and a slide lower the head with the body', () => {
    const hit: PvpBodyHit = { zone: 'torso', dist: 0 };
    const shoot = (y: number, stance: 'stand' | 'crouch' | 'slide'): string | null =>
      (intersectPlayerHitbox(0, y, 5, 0, 0, -1, 50, 0, 0, 0, 0, stance, hit) ? hit.zone : null);
    expect(shoot(1.6, 'stand')).toBe('head');
    expect(shoot(1.6, 'crouch')).toBeNull();
    expect(shoot(0.97, 'crouch')).toBe('head');
    expect(shoot(1.2, 'slide')).toBeNull();
    expect(shoot(0.72, 'slide')).toBe('head');
  });

  it('the same seed gives the same shell, inside its cone', () => {
    const a = new Float32Array(24), b = new Float32Array(24), c = new Float32Array(24);
    pvpPelletDirs(1234, 0, 0, -1, 0.05, 8, a);
    pvpPelletDirs(1234, 0, 0, -1, 0.05, 8, b);
    pvpPelletDirs(99, 0, 0, -1, 0.05, 8, c);
    expect([...a]).toEqual([...b]);
    expect([...a]).not.toEqual([...c]);
    for (let i = 0; i < 8; i++) {
      expect(Math.hypot(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])).toBeCloseTo(1, 5);
      expect(Math.acos(-a[i * 3 + 2])).toBeLessThanOrEqual(0.05 + 1e-6);
    }
  });

  it('thirty-two players cost four lights and the same handful of materials as two', () => {
    const scene = new THREE.Scene();
    const m = new RemotePlayerManager(scene, { localSlot: 0 });
    m.setLocal(0, 1, false);
    const everyone = (firing: boolean): PvpPlayerSnapshot[] => Array.from({ length: 32 }, (_, i) =>
      player(i, (i % 2 ? 1 : 2) as PvpTeam, [i * 2, 0, -8], { flags: F.alive | (firing ? F.firing : 0) | (i === 3 ? F.jet : 0) | (i === 4 ? F.spawnShield : 0) | (i === 5 ? F.carrier : 0) }));
    m.applySnapshot(snapshot(1, 1000, everyone(true)));
    m.applySnapshot(snapshot(2, 1033, everyone(true)));
    m.setServerTime(1100);
    const camera = new THREE.Vector3(0, 1.6, 0);
    for (let i = 0; i < 4; i++) m.update(DT, camera);
    const stats = m.stats();
    // Slot 0 is this client: thirty-one others are drawn.
    expect(stats.visible).toBe(31);
    expect(m.lights).toHaveLength(PVP_MUZZLE_LIGHTS);
    expect(count(scene, o => (o as THREE.Light).isLight === true)).toBe(4);
    expect(m.lights.filter(l => l.intensity > 0).length).toBeGreaterThan(0);
    expect(m.lights.filter(l => l.intensity > 0).length).toBeLessThanOrEqual(4);
    // The lit muzzles are the nearest ones: the far end of the line gets none.
    for (const l of m.lights) if (l.intensity > 0) expect(l.position.x).toBeLessThan(20);

    // Every player of a side holds the same two material objects: nothing is cloned for anybody.
    const syndicate = [...m.players.values()].filter(p => p.team === 1 && p.visible);
    const directorate = [...m.players.values()].filter(p => p.team === 2 && p.visible);
    expect(syndicate.length).toBeGreaterThan(10);
    expect(new Set(syndicate.map(p => p.materials.armor)).size).toBe(1);
    expect(new Set(syndicate.map(p => p.materials.trim)).size).toBe(1);
    expect(new Set(directorate.map(p => p.materials.armor)).size).toBe(1);
    expect(syndicate[0].materials.armor).not.toBe(directorate[0].materials.armor);
    expect(syndicate[0].materials.trim.color.getHex()).toBe(PVP_TEAM_LOOK[1].trim);
    expect(directorate[0].materials.trim.color.getHex()).toBe(PVP_TEAM_LOOK[2].trim);
    const used = new Set<THREE.Material>();
    scene.traverse(o => { const mat = (o as THREE.Mesh).material; if (mat) used.add(mat as THREE.Material); });
    expect(used.size).toBeLessThanOrEqual(11);
    // And the draws: body parts are instances, so thirty-one bodies are a few dozen calls, not hundreds.
    expect(stats.drawCalls).toBeLessThan(40);
    m.dispose();
    expect(count(scene, o => (o as THREE.Light).isLight === true)).toBe(0);
  });

  it('a free-for-all wears neutral amber, whoever they are', () => {
    const m = new RemotePlayerManager(new THREE.Scene(), { localSlot: 0 });
    m.setLocal(0, 0, true);
    m.applySnapshot(snapshot(1, 1000, [player(1, 0, [0, 0, -5]), player(2, 0, [3, 0, -5])]));
    expect(m.get(1)!.materials).toBe(m.get(2)!.materials);
    expect(m.get(1)!.materials.trim.color.getHex()).toBe(PVP_TEAM_LOOK[0].trim);
    m.dispose();
  });

  it('hides a body the moment it is killed and hands the gore the place and the throw', () => {
    const bursts: { slot: number; pos: number[]; impulse: number[]; headshot: boolean; weapon: string | null }[] = [];
    const m = new RemotePlayerManager(new THREE.Scene(), {
      localSlot: 0,
      onDeath: (b: PvpDeathBurst) => bursts.push({ slot: b.slot, pos: b.position.toArray(), impulse: b.impulse.toArray(), headshot: b.headshot, weapon: b.weaponId }),
    });
    m.setLocal(0, 1, false);
    m.applySnapshot(snapshot(10, 1000, [player(6, 2, [4, 0, -9], { weaponId: 'harrow' })]));
    m.setServerTime(1100);
    m.update(0);
    expect(m.get(6)!.visible).toBe(true);
    const kill: PvpKillEvent = { killer: 0, victim: 6, assist: PVP_NO_SLOT, source: 'harrow', zone: 'head', flags: PVP_KILL_FLAG.headshot, pos: [4.2, 0, -9.1], dir: [0, 0, -1] };
    m.handleKill(kill);
    expect(m.get(6)!.visible).toBe(false);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].slot).toBe(6);
    expect(bursts[0].pos).toEqual([4.2, 0, -9.1]);
    expect(bursts[0].headshot).toBe(true);
    expect(bursts[0].weapon).toBe('harrow');
    // Thrown along the shot, and a little off the ground.
    expect(bursts[0].impulse[2]).toBeLessThan(-3);
    expect(bursts[0].impulse[1]).toBeGreaterThan(0);
    // A snapshot from before the kill, arriving late, does not stand them up again.
    m.applySnapshot(snapshot(10, 1033, [player(6, 2, [4, 0, -9])]));
    m.update(DT);
    expect(m.get(6)!.visible).toBe(false);
    // The respawn does.
    m.applySnapshot(snapshot(11, 1066, [player(6, 2, [0, 0, -30])]));
    m.update(DT);
    expect(m.get(6)!.visible).toBe(true);
    expect(m.raycastRemotePlayers(new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(0, 0, -1), 100, 1, false)!.slot).toBe(6);
    m.dispose();
  });

  it('marks teammates always, enemies only when spotted, and never one behind a Signal Jammer', () => {
    const m = new RemotePlayerManager(new THREE.Scene(), { localSlot: 0 });
    m.setLocal(0, 1, false);
    const frame = (jam: boolean) => snapshot(1, 1000, [player(1, 1, [2, 0, -5]), player(2, 2, [0, 0, -9], { flags: F.alive | (jam ? F.jammed : 0) })]);
    m.applySnapshot(frame(false));
    m.setServerTime(1100);
    m.update(0, new THREE.Vector3());
    expect(m.get(1)!.tagged).toBe(true);
    expect(m.get(2)!.tagged).toBe(false);
    // A Sonar ping shows the enemy for its 2.5 s.
    m.spot(2, PVP_BRAIN_CHIPS.sonar.durationSec * 1000);
    m.update(0, new THREE.Vector3());
    expect(m.get(2)!.tagged).toBe(true);
    m.update(3, new THREE.Vector3());
    expect(m.get(2)!.tagged).toBe(false);
    // A Recon Drone shows them for as long as it flies, unless they are jammed.
    m.setRecon(true);
    m.update(0, new THREE.Vector3());
    expect(m.get(2)!.tagged).toBe(true);
    m.applySnapshot({ ...frame(true), tick: 2, timeMs: m.serverTimeMs });
    m.update(0.2, new THREE.Vector3());
    expect(m.get(2)!.jammed).toBe(true);
    expect(m.get(2)!.tagged).toBe(false);
    m.dispose();
  });
});

// ---------------------------------------------------------------------------------------------
// Pads, pods, capsules, objectives
// ---------------------------------------------------------------------------------------------

const pad = (over: Partial<PvpPickupState>): PvpPickupState => ({ id: 0, kind: 'weapon', state: 'ready', weapon: null, capsule: null, ammo: 0, timerMs: 0, pos: [0, 0, 0], ...over });

describe('PvpPickupVisuals (pickups.ts)', () => {
  it('lays Tier 1 and Tier 2 pads, and keeps the Tier 3 pod in orbit until it is called', () => {
    const v = new PvpPickupVisuals(new THREE.Scene(), { layout: ARENA });
    expect(v.pads.map(p => [p.tier, p.weapon, p.state])).toEqual([[1, 'awl', 'ready'], [2, 'rocket', 'ready']]);
    expect([...v.orbitals.values()].map(o => [o.id, o.weapon, o.phase])).toEqual([[2, 'lance', 'idle']]);
    v.update(DT);
    const stats = v.stats();
    // One mesh a kind of thing, not one a pad.
    expect(stats.drawCalls).toBeLessThan(20);
    expect(stats.materials).toBeLessThanOrEqual(8);
    expect(count(v.root, o => (o as THREE.Light).isLight === true)).toBe(0);
    // A pad that was taken shows its wait, and the HUD's list has it.
    v.applyPickupState([pad({ id: 1, state: 'respawning', weapon: 'rocket', timerMs: 75_000 })]);
    v.update(1);
    expect(v.pads[1].state).toBe('respawning');
    expect(v.pads[1].timerMs).toBeCloseTo(74_000, 0);
    const row = v.hudRows().find(r => r.name === 'ROCKET')!;
    expect(row.ready).toBe(false);
    expect(row.seconds).toBeCloseTo(74, 0);
    v.dispose();
  });

  it('the Tier 3 pod: fifteen seconds of beacon, a fall, a landing, an open pod with the weapon in it', () => {
    const seen: string[] = [];
    const v = new PvpPickupVisuals(new THREE.Scene(), {
      layout: ARENA,
      onOrbitalInbound: o => seen.push(`inbound ${o.weapon}`),
      onOrbitalImpact: (o, at) => seen.push(`impact ${o.weapon} ${at.x},${at.z}`),
      onPickupRequest: (kind, id) => seen.push(`ask ${kind} ${id}`),
    });
    expect(v.orbitalBeacons()[0].active).toBe(false);
    v.applyPickupState([pad({ id: 2, kind: 'orbital', state: 'telegraph', weapon: 'lance', timerMs: 15_000, pos: [12, 0, -5] })]);
    let b = v.orbitalBeacons()[0];
    expect(b.active).toBe(true);
    expect(b.phase).toBe('beacon');
    expect(b.secondsLeft).toBe(15);
    expect(seen).toEqual(['inbound lance']);
    expect(v.inboundDrop()?.weapon).toBe('lance');
    expect(v.hudRows().find(r => r.tier === 3)).toMatchObject({ inbound: true, ready: false });
    // Standing on the mark while it is still coming gets nothing.
    for (let i = 0; i < 10; i++) v.update(1, { pos: { x: 12, y: 0, z: -5 }, alive: true });
    b = v.orbitalBeacons()[0];
    expect(b.secondsLeft).toBeCloseTo(5, 3);
    expect(b.phase).toBe('beacon');
    for (let i = 0; i < 9; i++) v.update(0.5);
    expect(v.orbitalBeacons()[0].phase).toBe('falling');
    expect(seen).toEqual(['inbound lance']);
    // The server says it is down.
    v.applyPickupState([pad({ id: 2, kind: 'orbital', state: 'ready', weapon: 'lance', pos: [12, 0, -5] })]);
    expect(seen).toEqual(['inbound lance', 'impact lance 12,-5']);
    expect(v.orbitalBeacons()[0]).toMatchObject({ phase: 'impact', active: false, secondsLeft: 0 });
    for (let i = 0; i < 40; i++) v.update(DT, { pos: { x: 12, y: 0, z: -5 }, alive: true });
    expect(v.orbitalBeacons()[0].phase).toBe('open');
    expect(seen.filter(s => s === 'ask orbital 2').length).toBeGreaterThan(0);
    v.dispose();
  });

  it('has five kinds of capsule and no Time Warp, whatever a layout or a server says', () => {
    const rogue = { ...ARENA, capsules: [...ARENA.capsules, { id: 'warp', pos: [0, 0, 30] as Vec3, kind: 'timeWarp' as unknown as PvpCapsuleKind }] };
    const v = new PvpPickupVisuals(new THREE.Scene(), { layout: rogue });
    expect(v.capsuleKinds().sort()).toEqual(['ammo', 'armor', 'health', 'overcharge', 'speed']);
    expect(v.capsules).toHaveLength(5);
    expect(v.capsuleKinds() as string[]).not.toContain('timeWarp');
    v.applyPickupState([pad({ id: 0, kind: 'capsule', state: 'ready', capsule: 'timeWarp' as unknown as PvpCapsuleKind })]);
    expect(v.capsules[0].kind).toBe('health');
    // The wire cannot name one either.
    expect(WIRE_CAPSULES as readonly string[]).toEqual(['health', 'armor', 'ammo', 'overcharge', 'speed']);
    expect(PVP_DISABLED_FEATURES.timeWarpCapsule).toBe(true);
    v.dispose();
  });

  it('asks for what the player stands on, and throws them off a jump pad', () => {
    const asked: string[] = [];
    const thrown: number[][] = [];
    const v = new PvpPickupVisuals(new THREE.Scene(), {
      layout: ARENA, onPickupRequest: (kind, id) => asked.push(`${kind} ${id}`), onJumpPad: (p, vel) => thrown.push([...p.velocity, vel.y]),
    });
    v.update(DT, { pos: { x: 20, y: 0, z: 20 }, alive: true });
    expect(asked).toEqual([]);
    v.update(DT, { pos: { x: 5.5, y: 0, z: 0.3 }, alive: true });
    expect(asked).toEqual(['weapon 0']);
    // Not every frame: the server may be saying no.
    v.update(DT, { pos: { x: 5.5, y: 0, z: 0.3 }, alive: true });
    expect(asked).toEqual(['weapon 0']);
    v.update(DT, { pos: { x: -6, y: 0, z: 6 }, alive: true });
    expect(asked).toEqual(['weapon 0', 'capsule 0']);
    // A dead player picks nothing up.
    v.update(1, { pos: { x: 8, y: 0, z: 6 }, alive: false });
    expect(asked).toHaveLength(2);
    // A pad on its wait is not asked for.
    v.applyPickupState([pad({ id: 0, state: 'respawning', timerMs: 45_000 })]);
    v.update(1, { pos: { x: 5, y: 0, z: 0 }, alive: true });
    expect(asked).toHaveLength(2);
    v.update(DT, { pos: { x: 0.5, y: 0.1, z: 20 }, alive: true });
    expect(thrown).toEqual([[0, 18, -6, 18]]);
    v.update(DT, { pos: { x: 0.5, y: 0.1, z: 20 }, alive: true });
    expect(thrown).toHaveLength(1);
    v.dispose();
  });

  it('draws what the dead dropped until its time is up, and the objectives where the server has them', () => {
    const asked: string[] = [];
    const v = new PvpPickupVisuals(new THREE.Scene(), { layout: ARENA, onPickupRequest: (kind, id) => asked.push(`${kind} ${id}`) });
    v.applyPickupState([pad({ id: 900, kind: 'dropped', weapon: 'rocket', ammo: 2, timerMs: 20_000, pos: [3, 0, -3] })]);
    v.update(DT, { pos: { x: 3, y: 0, z: -3 }, alive: true });
    expect(asked).toEqual(['dropped 900']);
    expect(v.dropped.get(900)!.ammo).toBe(2);
    v.update(21);
    expect(v.dropped.size).toBe(0);
    const objective = (over: Partial<PvpObjectiveState>): PvpObjectiveState => ({ id: 0, kind: 'control_point', owner: 0, capturer: 0, progress: 0, contested: false, locked: false, carrier: PVP_NO_SLOT, timerMs: 0, pos: [0, 0, 0], ...over });
    v.applyObjectiveState([
      objective({ id: 2, owner: 1, capturer: 2, progress: 0.4, contested: true, pos: CP[2] as [number, number, number] }),
      objective({ id: 1, kind: 'flag', owner: 2, carrier: 3, pos: [9, 0, 9] }),
      objective({ id: 0, kind: 'bomb_site', owner: 2, timerMs: 20_000, pos: [-30, 0, 0] }),
    ]);
    expect(v.objectives.map(o => [o.kind, o.radius])).toEqual([['control_point', 3], ['flag', 1.6], ['bomb_site', 3]]);
    v.update(DT);
    expect(v.stats().instances).toBeGreaterThan(10);
    v.dispose();
  });
});

// ---------------------------------------------------------------------------------------------
// A stand-in DOM for the HUD
// ---------------------------------------------------------------------------------------------

type Listener = (event: Record<string, unknown>) => void;

class FakeEl {
  readonly tagName: string;
  parent: FakeEl | null = null;
  kids: (FakeEl | string)[] = [];
  id = '';
  className = '';
  readonly style: Record<string, unknown> & { setProperty(name: string, value: string): void } = {
    setProperty(name: string, value: string) { (this as Record<string, unknown>)[name] = value; },
  };
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  private names(): string[] { return this.className.split(/\s+/).filter(Boolean); }
  get classList() {
    return {
      contains: (n: string): boolean => this.names().includes(n),
      add: (n: string): void => { if (!this.names().includes(n)) this.className = [...this.names(), n].join(' '); },
      remove: (n: string): void => { this.className = this.names().filter(x => x !== n).join(' '); },
      toggle: (n: string, force?: boolean): boolean => {
        const on = force ?? !this.names().includes(n);
        this.className = (on ? [...this.names().filter(x => x !== n), n] : this.names().filter(x => x !== n)).join(' ');
        return on;
      },
    };
  }
  get children(): FakeEl[] { return this.kids.filter((k): k is FakeEl => k instanceof FakeEl); }
  append(...nodes: (FakeEl | string)[]): void {
    for (const node of nodes) {
      if (node instanceof FakeEl) { node.remove(); node.parent = this; }
      this.kids.push(node);
    }
  }
  replaceChildren(...nodes: (FakeEl | string)[]): void {
    for (const k of this.kids) if (k instanceof FakeEl) k.parent = null;
    this.kids = [];
    this.append(...nodes);
  }
  remove(): void {
    if (!this.parent) return;
    this.parent.kids = this.parent.kids.filter(k => k !== this);
    this.parent = null;
  }
  get textContent(): string { return this.kids.map(k => (typeof k === 'string' ? k : k.textContent)).join(''); }
  set textContent(value: string) { this.replaceChildren(...(value ? [value] : [])); }
  setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
  getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void { this.listeners.get(type)?.delete(fn); }
  click(): void { for (const fn of [...(this.listeners.get('click') ?? [])]) fn({ type: 'click', target: this }); }
  /** Shown: neither it nor anything it sits in has been hidden. */
  get shown(): boolean {
    for (let el: FakeEl | null = this; el; el = el.parent) if (el.style.display === 'none') return false;
    return true;
  }
  /** Every element below this one that wears the class, in order. */
  all(cls: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (el: FakeEl): void => {
      for (const k of el.children) {
        if (k.classList.contains(cls)) out.push(k);
        walk(k);
      }
    };
    walk(this);
    return out;
  }
  one(cls: string): FakeEl {
    const found = this.all(cls)[0];
    if (!found) throw new Error(`no .${cls}`);
    return found;
  }
  /** The text a player could read: hidden parts left out. */
  get visibleText(): string {
    if (this.style.display === 'none') return '';
    return this.kids.map(k => (typeof k === 'string' ? k : k.visibleText)).join(' ');
  }
}

class FakeDoc {
  readonly body = new FakeEl('body');
  readonly head = new FakeEl('head');
  createElement(tag: string): FakeEl { return new FakeEl(tag); }
  createElementNS(_ns: string, tag: string): FakeEl { return new FakeEl(tag); }
  getElementById(id: string): FakeEl | null {
    return [...this.head.children, ...this.body.children].find(el => el.id === id) ?? null;
  }
}

function makeHud(extra: ConstructorParameters<typeof PvpHud>[0] = {}): { hud: PvpHud; root: FakeEl; doc: FakeDoc } {
  const doc = new FakeDoc();
  const hud = new PvpHud({ document: doc as unknown as Document, parent: doc.body as unknown as HTMLElement, ...extra });
  return { hud, root: hud.root as unknown as FakeEl, doc };
}

const matchOf = (mode: PvpModeId, over: Partial<S2CMatchState> = {}): S2CMatchState => ({
  op: S2C_MATCH_STATE, phase: 'live', mode, mapId: 'test_arena', round: 1, scoreA: 0, scoreB: 0, scoreLimit: 50, timeLeftMs: 300_000, winner: 0, winnerSlot: WIRE_NO_SLOT,
  mutators: [], ...over,
});
const rowOf = (slot: number, team: PvpTeam, name: string, over: Partial<PvpScoreboardRow> = {}): PvpScoreboardRow => ({
  slot, team, name, kills: 0, deaths: 0, assists: 0, objective: 0, score: 0, streak: 0, pingMs: 30, bot: false, alive: true, ...over,
});
const ROWS: PvpScoreboardRow[] = [
  rowOf(0, 1, 'ALPHA', { kills: 4, deaths: 1, assists: 2, objective: 200, score: 700, streak: 3, pingMs: 42 }),
  rowOf(1, 2, 'BRAVO', { kills: 9, deaths: 2, assists: 0, objective: 0, score: 925, streak: 5, pingMs: 18 }),
  rowOf(2, 1, 'CINDER', { kills: 1, deaths: 5, assists: 4, objective: 400, score: 750, pingMs: 77, alive: false }),
  rowOf(3, 2, 'LEDGER', { kills: 2, deaths: 4, score: 200, bot: true, pingMs: 0 }),
];
const objectiveOf = (over: Partial<PvpObjectiveState>): PvpObjectiveState => ({
  id: 0, kind: 'control_point', owner: 0, capturer: 0, progress: 0, contested: false, locked: false, carrier: PVP_NO_SLOT, timerMs: 0, pos: [0, 0, 0], ...over,
});

describe('PvpHud (hud.ts)', () => {
  it('shows both scores, the clock, the mode and the phase', () => {
    const { hud, root, doc } = makeHud();
    expect(doc.body.children).toContain(root);
    expect(root.classList.contains('pvp-hud')).toBe(true);
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('tdm', { phase: 'warmup', scoreA: 0, scoreB: 0, timeLeftMs: 5000 }));
    expect(root.one('pvp-hud-phase').textContent).toBe('WARMUP');
    expect(root.one('pvp-hud-phase').shown).toBe(true);
    hud.setMatch(matchOf('tdm', { scoreA: 12, scoreB: 9, timeLeftMs: 125_000 }));
    const scores = root.all('pvp-hud-score-n').map(e => e.textContent);
    expect(scores).toEqual(['12', '9']);
    expect(root.all('pvp-hud-score-k').map(e => e.textContent)).toEqual(['SYNDICATE', 'DIRECTORATE']);
    expect(root.all('pvp-hud-score')[0].classList.contains('lead')).toBe(true);
    expect(root.all('pvp-hud-score')[1].classList.contains('lead')).toBe(false);
    expect(root.one('pvp-hud-timer').textContent).toBe('2:05');
    expect(root.one('pvp-hud-mode').textContent).toContain('Dispute Resolution');
    expect(root.one('pvp-hud-phase').textContent).toBe('LIVE');
    // The clock runs between the server's messages, and LIVE comes down after a moment.
    hud.update(5);
    expect(root.one('pvp-hud-timer').textContent).toBe('2:00');
    expect(root.one('pvp-hud-phase').shown).toBe(false);
    hud.setMatch(matchOf('tdm', { phase: 'halftime', timeLeftMs: 4000 }));
    expect(root.one('pvp-hud-phase').textContent).toBe('HALFTIME');
    expect(root.one('pvp-hud-phase').shown).toBe(true);
    // Time up and nobody ahead: it runs on.
    hud.setMatch(matchOf('tdm', { scoreA: 5, scoreB: 5, timeLeftMs: 0 }));
    expect(root.one('pvp-hud-phase').textContent).toBe('OVERTIME');
    expect(root.one('pvp-hud-phase').shown).toBe(true);
    expect(root.one('pvp-hud-timer').textContent).toBe('0:00');
    hud.dispose();
    expect(doc.body.children).not.toContain(root);
  });

  it('carries its own layout for a page without pvp.css, in a layer the real sheet beats', () => {
    const { doc } = makeHud();
    const style = doc.getElementById('pvp-hud-fallback')!;
    expect(style.tagName).toBe('STYLE');
    expect(style.textContent).toBe(PVP_HUD_FALLBACK_CSS);
    expect(PVP_HUD_FALLBACK_CSS.startsWith('@layer pvp-hud-fallback {')).toBe(true);
    for (const cls of ['.pvp-hud-top', '.pvp-hud-feed', '.pvp-hud-board', '.pvp-hud-deathcam', '.pvp-hud-post', '.pvp-hud-vote-card', '.pvp-hud-hit', '.pvp-hud-streak']) {
      expect(PVP_HUD_FALLBACK_CSS).toContain(cls);
    }
    // A second HUD on the page does not add it twice.
    new PvpHud({ document: doc as unknown as Document, parent: doc.body as unknown as HTMLElement });
    expect(doc.head.children.filter(e => e.id === 'pvp-hud-fallback')).toHaveLength(1);
  });

  it('TDM: the limit. FFA: your rank and the leader', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setScoreboard(ROWS);
    hud.setMatch(matchOf('tdm', { scoreLimit: 75 }));
    expect(root.one('pvp-hud-objective').textContent).toBe('FIRST TO 75');
    hud.setMatch(matchOf('ffa', { scoreLimit: 30, scoreA: 9, scoreB: 4 }));
    expect(root.one('pvp-hud-objective').textContent).toBe('RANK 3/4 · LEADER BRAVO 9 · FIRST TO 30');
    expect(root.all('pvp-hud-score-k').map(e => e.textContent)).toEqual(['YOU', 'BRAVO']);
    expect(root.all('pvp-hud-score-n').map(e => e.textContent)).toEqual(['4', '9']);
  });

  it('5-CP: the chain A to E with owners, locks, the fight and the capture filling', () => {
    const picked: number[] = [];
    const { hud, root } = makeHud({ onObjectiveClick: o => picked.push(o.id) });
    hud.setLocal(0, 1);
    hud.setLayout(ARENA);
    hud.setMatch(matchOf('cp5', { scoreLimit: 2 }));
    hud.setObjectives([
      objectiveOf({ id: 0, owner: 1, locked: true }), objectiveOf({ id: 1, owner: 1, locked: true }),
      objectiveOf({ id: 2, owner: 0, capturer: 1, progress: 0.5, contested: true }), objectiveOf({ id: 3, owner: 2 }), objectiveOf({ id: 4, owner: 2, locked: true }),
    ]);
    const nodes = root.one('pvp-hud-objectives').all('pvp-hud-obj');
    expect(nodes.map(n => n.one('pvp-hud-obj-t').textContent)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(root.one('pvp-hud-objectives').all('pvp-hud-link')).toHaveLength(4);
    expect(nodes.map(n => n.classList.contains('locked'))).toEqual([true, true, false, false, true]);
    expect(nodes.map(n => n.all('pvp-hud-obj-lock').length)).toEqual([1, 1, 0, 0, 1]);
    expect(nodes[0].classList.contains('pvp-hud-a') && nodes[0].classList.contains('owned')).toBe(true);
    expect(nodes[3].classList.contains('pvp-hud-b')).toBe(true);
    expect(nodes[2].classList.contains('contested')).toBe(true);
    expect(nodes[2].classList.contains('owned')).toBe(false);
    expect(nodes[2].one('pvp-hud-obj-fill').style.transform).toBe('scaleX(0.500)');
    expect(String(nodes[2].one('pvp-hud-obj-ring').style.background)).toContain('180deg');
    expect(nodes[2].style['--pvp-cap']).toBe('var(--pvp-team-a)');
    expect(root.one('pvp-hud-objective').textContent).toBe('CONTESTED');
    nodes[3].click();
    expect(picked).toEqual([3]);
  });

  it('Conquest: the facilities, both ticket bars and who is bleeding', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setLayout({ ...ARENA, controlPoints: [...ARENA.controlPoints!, { ...ARENA.controlPoints![0], id: 'motor_pool', name: 'Motor Pool', order: 5 }, { ...ARENA.controlPoints![0], id: 'mech_bay', name: 'Mech Bay', order: 6 }] });
    hud.setMatch(matchOf('conquest', { scoreA: 150, scoreB: 80, scoreLimit: 200 }));
    hud.setObjectives([0, 1, 2, 3, 4, 5, 6].map(id => objectiveOf({ id, owner: (id < 4 ? 1 : id < 6 ? 2 : 0) as PvpTeam, locked: id === 6 })));
    const nodes = root.one('pvp-hud-objectives').all('pvp-hud-obj');
    expect(nodes).toHaveLength(7);
    expect(nodes.map(n => n.one('pvp-hud-obj-t').textContent).slice(5)).toEqual(['MP', 'MB']);
    expect(nodes[6].all('pvp-hud-obj-lock')).toHaveLength(1);
    const bars = root.all('pvp-hud-ticket');
    expect(bars).toHaveLength(2);
    expect(bars[0].one('pvp-hud-ticket-fill').style.transform).toBe('scaleX(0.750)');
    expect(bars[1].one('pvp-hud-ticket-fill').style.transform).toBe('scaleX(0.400)');
    // Four facilities to two: the Directorate loses tickets.
    expect(bars[1].classList.contains('bleed')).toBe(true);
    expect(bars[0].classList.contains('bleed')).toBe(false);
    expect(root.one('pvp-hud-bleed').textContent).toBe('DIRECTORATE BLEEDING');
  });

  it('Attack / Defend: the stage and which side of it this player is on', () => {
    const { hud, root } = makeHud();
    hud.setLayout(ARENA);
    hud.setLocal(1, 2);
    hud.setMatch(matchOf('attack_defend', { scoreLimit: 5 }));
    // Stage 1 has fallen to the Directorate; the first point of stage 2 is open and the Syndicate holds it.
    const objectives = [0, 1, 2, 3, 4].map(id => objectiveOf({ id, owner: (id < 2 ? 2 : 1) as PvpTeam, locked: id !== 2 }));
    hud.setObjectives(objectives);
    const badges = root.one('pvp-hud-objectives').all('pvp-hud-badge').map(b => b.textContent);
    expect(badges).toEqual(['STAGE 2/3', 'ATTACK']);
    expect(root.one('pvp-hud-objectives').all('pvp-hud-obj')).toHaveLength(5);
    hud.setLocal(0, 1);
    hud.setObjectives(objectives);
    expect(root.one('pvp-hud-objectives').all('pvp-hud-badge').map(b => b.textContent)).toEqual(['STAGE 2/3', 'DEFEND']);
  });

  it('King of the Hill: who holds it, both clocks, and the fight', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('koth', { scoreA: 83, scoreB: 40, scoreLimit: 180 }));
    hud.setObjectives([objectiveOf({ id: 2, kind: 'hill', owner: 1, timerMs: 45_000 })]);
    expect(root.one('pvp-hud-objective').textContent).toBe('HILL · SYNDICATE HOLDS · 1:23 / 0:40 OF 3:00 · MOVES IN 0:45');
    const node = root.one('pvp-hud-objectives').one('pvp-hud-obj');
    expect(node.classList.contains('pvp-hud-a') && node.classList.contains('owned')).toBe(true);
    hud.setObjectives([objectiveOf({ id: 2, kind: 'hill', owner: 1, contested: true })]);
    expect(root.one('pvp-hud-objectives').one('pvp-hud-obj').classList.contains('contested')).toBe(true);
    expect(root.one('pvp-hud-objective').textContent).toContain('CONTESTED');
  });

  it('Capture the Flag: each flag home, carried or dropped', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setScoreboard(ROWS);
    hud.setMatch(matchOf('ctf', { scoreLimit: 3 }));
    const flags = (a: Partial<PvpObjectiveState>, b: Partial<PvpObjectiveState>) => hud.setObjectives([objectiveOf({ id: 0, kind: 'flag', owner: 1, ...a }), objectiveOf({ id: 1, kind: 'flag', owner: 2, ...b })]);
    flags({}, {});
    expect(root.all('pvp-hud-flag-s').map(e => e.textContent)).toEqual(['HOME', 'HOME']);
    flags({ carrier: 1 }, { timerMs: 12_000 });
    expect(root.all('pvp-hud-flag-s').map(e => e.textContent)).toEqual(['CARRIED · BRAVO', 'DROPPED · 0:12']);
    expect(root.all('pvp-hud-flag-s').map(e => e.classList.contains('away'))).toEqual([true, true]);
    expect(root.all('pvp-hud-flag')[0].classList.contains('pvp-hud-a')).toBe(true);
    expect(root.one('pvp-hud-objective').textContent).toBe('FIRST TO 3 CAPTURES');
  });

  it('Demolition: who is alive, the round score, and the planted bomb counting down', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setScoreboard([...ROWS, rowOf(4, 1, 'E'), rowOf(5, 1, 'F'), rowOf(6, 1, 'G'), rowOf(7, 1, 'H'), rowOf(8, 2, 'I'), rowOf(9, 2, 'J'), rowOf(10, 2, 'K')]);
    hud.setMatch(matchOf('demolish', { round: 4, scoreA: 2, scoreB: 1, scoreLimit: 7 }));
    hud.setObjectives([objectiveOf({ id: 0, kind: 'bomb_site' }), objectiveOf({ id: 1, kind: 'bomb_site', progress: 0.3, capturer: 2 })]);
    // CINDER is dead: five of the Syndicate, five of the Directorate less nobody.
    expect(root.one('pvp-hud-objectives').all('pvp-hud-badge')[0].textContent).toBe('5v5');
    expect(root.one('pvp-hud-objectives').all('pvp-hud-obj').map(n => n.one('pvp-hud-obj-t').textContent)).toEqual(['A', 'B']);
    expect(root.one('pvp-hud-objective').textContent).toBe('ROUND 4 · 2-1 · FIRST TO 7');
    hud.setScoreboard([...ROWS.map(r => (r.slot === 1 ? { ...r, alive: false } : r)), rowOf(4, 1, 'E'), rowOf(5, 1, 'F'), rowOf(6, 1, 'G'), rowOf(8, 2, 'I'), rowOf(9, 2, 'J'), rowOf(10, 2, 'K')]);
    hud.setObjectives([objectiveOf({ id: 0, kind: 'bomb_site', locked: true }), objectiveOf({ id: 1, kind: 'bomb_site', owner: 2, timerMs: 17_500 })]);
    const badges = root.one('pvp-hud-objectives').all('pvp-hud-badge').map(b => b.textContent);
    expect(badges).toEqual(['4v4', 'SITE B']);
    expect(root.one('pvp-hud-bomb-fill').style.transform).toBe('scaleX(0.500)');
    expect(root.one('pvp-hud-objective').textContent).toBe('BOMB PLANTED · 18');
  });

  it('the kill feed: five lines at most, names in their colours, the weapon, the headshot', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('tdm'));
    hud.setScoreboard(ROWS);
    const kill = (over: Partial<PvpKillEvent>): PvpKillEvent => ({ killer: 1, victim: 2, assist: PVP_NO_SLOT, source: 'harrow', zone: 'torso', flags: 0, pos: [0, 0, 0], dir: [0, 0, 1], ...over });
    hud.addKill(kill({ killer: 0, victim: 1, source: 'awl', zone: 'head', flags: PVP_KILL_FLAG.headshot }));
    let line = root.one('pvp-hud-feed').one('pvp-hud-kill');
    expect(line.classList.contains('me')).toBe(true);
    const who = line.all('pvp-hud-kill-who');
    expect(who.map(w => w.textContent)).toEqual(['ALPHA', 'BRAVO']);
    expect(who[0].classList.contains('pvp-hud-a')).toBe(true);
    expect(who[1].classList.contains('pvp-hud-b')).toBe(true);
    expect(line.one('pvp-hud-kill-weapon').textContent).toBe('AWL');
    expect(line.all('pvp-hud-kill-flag').map(f => f.textContent)).toEqual(['HEADSHOT']);
    expect(line.one('pvp-hud-kill-how').children[0].tagName).toBe('SVG');
    // The world kills without a name on the left; a streak is named.
    hud.addKill(kill({ killer: PVP_NO_SLOT, victim: 3, source: 'fall' }));
    hud.addKill(kill({ killer: 1, victim: 2, source: 'airstrike' }));
    const lines = root.one('pvp-hud-feed').all('pvp-hud-kill');
    expect(lines[1].all('pvp-hud-kill-who').map(w => w.textContent)).toEqual(['LEDGER']);
    expect(lines[1].classList.contains('me')).toBe(false);
    expect(lines[2].one('pvp-hud-kill-weapon').textContent).toBe('PRECISION AIRSTRIKE');
    for (let i = 0; i < 6; i++) hud.addKill(kill({ killer: 1, victim: 2, source: 'rivet' }));
    expect(root.one('pvp-hud-feed').all('pvp-hud-kill')).toHaveLength(5);
    // And they go away by themselves.
    hud.update(7);
    expect(root.one('pvp-hud-feed').all('pvp-hud-kill')).toHaveLength(0);
    line = root.one('pvp-hud-feed');
    expect(line.children).toHaveLength(0);
  });

  it('Tab: the board, each side sorted by score, with K D A, objective, streak, ping and the bots marked', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('tdm', { scoreA: 5, scoreB: 11 }));
    hud.setScoreboard(ROWS);
    const board = root.one('pvp-hud-board');
    expect(board.shown).toBe(false);
    hud.showScoreboard(true);
    expect(board.shown).toBe(true);
    // It stands where the mode's strip was.
    expect(root.one('pvp-hud-objectives').shown).toBe(false);
    const teams = board.all('pvp-hud-team');
    expect(teams).toHaveLength(2);
    expect(teams.map(t => t.one('pvp-hud-team-n').textContent)).toEqual(['SYNDICATE', 'DIRECTORATE']);
    expect(teams.map(t => t.one('pvp-hud-team-v').textContent)).toEqual(['5', '11']);
    const head = teams[0].one('head');
    expect(head.children.map(c => c.textContent)).toEqual(['CALLSIGN', 'K', 'D', 'A', 'OBJ', 'STREAK', 'PING']);
    const body = (team: FakeEl) => team.all('pvp-hud-brow').filter(r => !r.classList.contains('head'));
    // CINDER has the higher score, so stands above ALPHA.
    expect(body(teams[0]).map(r => r.children.map(c => c.textContent))).toEqual([
      ['CINDER', '1', '5', '4', '400', '0', '77'],
      ['ALPHA', '4', '1', '2', '200', '3', '42'],
    ]);
    expect(body(teams[1]).map(r => r.children[0].textContent)).toEqual(['BRAVO', 'LEDGER']);
    expect(body(teams[0])[1].classList.contains('me')).toBe(true);
    expect(body(teams[0])[0].classList.contains('dead')).toBe(true);
    expect(body(teams[1])[1].classList.contains('bot')).toBe(true);
    expect(body(teams[1])[1].children[6].textContent).toBe('-');
    expect(body(teams[1])[0].getAttribute('data-team')).toBe('2');
    // A free-for-all is one list.
    hud.setMatch(matchOf('ffa'));
    hud.setScoreboard(ROWS.map(r => ({ ...r, team: 0 as PvpTeam })));
    expect(board.all('pvp-hud-team')).toHaveLength(1);
    expect(body(board.one('pvp-hud-team')).map(r => r.children[0].textContent)).toEqual(['BRAVO', 'CINDER', 'ALPHA', 'LEDGER']);
    hud.showScoreboard(false);
    expect(board.shown).toBe(false);
    expect(root.one('pvp-hud-objectives').shown).toBe(true);
  });

  it('the death cam: who, with what and how fitted, what they had left, how far, what hit, and the wait', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('tdm'));
    hud.setScoreboard(ROWS);
    const info: PvpDeathCamInfo = {
      killer: 1, source: 'harrow', mods: ['harrowAcog', 'harrowAp'], killerHp: 87, killerArmor: 20, implants: ['bloodthirst', 'chainReaction'], brainChip: 'jammer',
      killerPos: [0, 0, -23], damage: [{ source: 'harrow', amount: 104, hits: 4 }, { source: 'grenade', amount: 46, hits: 1 }], respawnMs: 3000,
    };
    const card = root.one('pvp-hud-deathcam');
    expect(card.shown).toBe(false);
    hud.showDeathCam(info, 23.4);
    expect(card.shown).toBe(true);
    expect(card.classList.contains('pvp-hud-b')).toBe(true);
    expect(card.one('pvp-hud-dc-who').textContent).toBe('BRAVO');
    expect(card.one('pvp-hud-dc-weapon').textContent).toBe('HARROW');
    expect(card.one('pvp-hud-dc-mods').textContent.split(' · ')).toHaveLength(2);
    expect(card.one('pvp-hud-dc-hp').textContent).toBe('87 HP LEFT');
    expect(card.one('pvp-hud-dc-armor').textContent).toBe('20 ARMOR');
    expect(card.one('pvp-hud-dc-dist').textContent).toBe('23 M');
    expect(card.one('pvp-hud-dc-implants').textContent).toBe('BLOODTHIRST · CHAIN REACTION');
    expect(card.one('pvp-hud-dc-chip').textContent).toBe('SIGNAL JAMMER BRAIN CHIP');
    expect(card.all('pvp-hud-dc-row').map(r => r.children.map(c => c.textContent))).toEqual([['HARROW', '104', '4 HITS'], ['FRAG', '46', '1 HIT']]);
    expect(card.one('pvp-hud-respawn-t').textContent).toBe('3.0');
    expect(card.one('pvp-hud-hint').textContent).toBe('L CHANGE LOADOUT');
    expect(card.one('pvp-hud-hint').children[0].tagName).toBe('B');
    hud.update(1.5);
    expect(card.one('pvp-hud-respawn-t').textContent).toBe('1.5');
    expect(card.one('pvp-hud-respawn-fill').style.transform).toBe('scaleX(0.500)');
    hud.update(2);
    expect(card.one('pvp-hud-respawn-t').textContent).toBe('READY');
    hud.hideDeathCam();
    expect(card.shown).toBe(false);
    // Killed by the map: no vitals to show.
    hud.showDeathCam({ ...info, killer: PVP_NO_SLOT, source: 'fall', mods: [] }, 0);
    expect(card.one('pvp-hud-dc-who').textContent).toBe('THE SITE');
    expect(card.all('pvp-hud-dc-hp')).toHaveLength(0);
  });

  it('after the match: the ruling, the names worth reading out, and a vote that a click casts', () => {
    const votes: number[][] = [];
    const { hud, root } = makeHud({ onVote: (vote, choice) => votes.push([vote, choice]), mapName: id => `MAP ${id}` });
    hud.setLocal(0, 1);
    hud.setScoreboard(ROWS);
    const post = root.one('pvp-hud-post');
    hud.setMatch(matchOf('tdm', { scoreA: 31, scoreB: 50 }));
    expect(post.shown).toBe(false);
    hud.setMatch(matchOf('tdm', { phase: 'postmatch', scoreA: 31, scoreB: 50, winner: 2 }));
    expect(post.shown).toBe(true);
    expect(post.one('pvp-hud-ruling').textContent).toBe('CLAIM AWARDED TO DIRECTORATE');
    expect(post.one('pvp-hud-ruling').classList.contains('pvp-hud-b')).toBe(true);
    const mvps = post.all('pvp-hud-mvp');
    expect(mvps.map(m => [m.one('pvp-hud-mvp-k').textContent, m.one('pvp-hud-mvp-who').textContent])).toEqual([
      ['MOST VALUABLE CONTRACTOR', 'BRAVO'], ['MOST TERMINATIONS', 'BRAVO'], ['TOP OBJECTIVE', 'CINDER'], ['LONGEST STREAK', 'BRAVO'],
    ]);
    hud.setVote({
      op: S2C_VOTE_STATE, vote: 7, open: true, timeLeftMs: 15_000,
      options: [{ mapId: 'sandglass', mode: 'demolish', votes: 2 }, { mapId: 'spindle', mode: 'ffa', votes: 0 }, { mapId: 'abattoir', mode: 'koth', votes: 1 }],
    });
    const cards = post.all('pvp-hud-vote-card');
    expect(cards).toHaveLength(3);
    expect(cards.map(c => c.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(cards.map(c => c.one('pvp-hud-vote-map').textContent)).toEqual(['MAP sandglass', 'MAP spindle', 'MAP abattoir']);
    expect(cards.map(c => c.one('pvp-hud-vote-mode').textContent)).toEqual(['Summary Judgment', 'Open Contract', 'Priority Claim']);
    expect(cards.map(c => c.one('pvp-hud-vote-n').textContent)).toEqual(['2 VOTES', '0 VOTES', '1 VOTE']);
    expect(post.one('pvp-hud-vote-t').textContent).toBe('NEXT CONTRACT IN 15');
    hud.update(4.2);
    expect(post.one('pvp-hud-vote-t').textContent).toBe('NEXT CONTRACT IN 11');
    cards[2].click();
    expect(votes).toEqual([[7, 2]]);
    expect(hud.voted).toEqual([7, 2]);
    expect(post.all('pvp-hud-vote-card').map(c => c.classList.contains('on'))).toEqual([false, false, true]);
    // The server's count comes back with this player's vote in it.
    hud.setVote({
      op: S2C_VOTE_STATE, vote: 7, open: true, timeLeftMs: 9000,
      options: [{ mapId: 'sandglass', mode: 'demolish', votes: 2 }, { mapId: 'spindle', mode: 'ffa', votes: 0 }, { mapId: 'abattoir', mode: 'koth', votes: 2 }],
    });
    expect(post.all('pvp-hud-vote-card')[2].one('pvp-hud-vote-n').textContent).toBe('2 VOTES');
    expect(post.all('pvp-hud-vote-card')[2].classList.contains('on')).toBe(true);
    // Closed: a click does nothing.
    hud.setVote({ op: S2C_VOTE_STATE, vote: 7, open: false, timeLeftMs: 0, options: [{ mapId: 'sandglass', mode: 'demolish', votes: 2 }] });
    post.all('pvp-hud-vote-card')[0].click();
    expect(votes).toHaveLength(1);
    expect(post.one('pvp-hud-vote-t').textContent).toBe('VOTE CLOSED');
    // A free-for-all is awarded to a name; the next match takes the ruling down.
    hud.setMatch(matchOf('ffa', { phase: 'postmatch', winnerSlot: 2 }));
    expect(post.one('pvp-hud-ruling').textContent).toBe('CLAIM AWARDED TO CINDER');
    hud.setMatch(matchOf('ffa', { phase: 'warmup' }));
    expect(post.shown).toBe(false);
  });

  it('says BRAIN CHIP, names only the four PVP has, and has no word for Focus', () => {
    const { hud, root } = makeHud();
    hud.setLocal(0, 1);
    hud.setMatch(matchOf('tdm'));
    const cell = root.one('pvp-hud-chip');
    expect(cell.shown).toBe(false);
    const seen: string[] = [];
    for (const id of ['sonar', 'thermal', 'kata', 'jammer'] as const) {
      hud.setBrainChip({ id, cooldown: 0, active: false });
      expect(cell.shown).toBe(true);
      expect(cell.one('pvp-hud-chip-k').textContent).toBe('BRAIN CHIP [T]');
      expect(cell.one('pvp-hud-chip-k').textContent).toContain(PVP_BRAIN_CHIP_LABEL);
      seen.push(cell.one('pvp-hud-streak-n').textContent);
    }
    expect(seen).toEqual(['SONAR', 'THERMAL', 'GUN KATA', 'SIGNAL JAMMER']);
    expect(cell.classList.contains('ready')).toBe(true);
    hud.setBrainChip({ id: 'sonar', cooldown: 0.75, active: true });
    expect(cell.classList.contains('ready')).toBe(false);
    expect(cell.classList.contains('active')).toBe(true);
    expect(cell.one('pvp-hud-streak-fill').style.transform).toBe('scaleX(0.250)');
    // Something that is not a PVP brain chip arriving anyway: the cell goes away rather than print it.
    hud.setBrainChip({ id: 'focus' as never, cooldown: 0, active: false });
    expect(cell.shown).toBe(false);
    hud.setBrainChip({ id: 'jammer', cooldown: 0, active: false });
    // Nowhere on the HUD, shown or hidden, is the word; and every "chip" a player can read is a "brain chip".
    hud.showDeathCam({ killer: PVP_NO_SLOT, source: 'world', mods: [], killerHp: 0, killerArmor: 0, implants: [], brainChip: 'kata', killerPos: [0, 0, 0], damage: [], respawnMs: 3000 }, 0);
    expect(root.textContent.toUpperCase()).not.toContain('FOCUS');
    expect(PVP_HUD_FALLBACK_CSS.toUpperCase()).not.toContain('FOCUS');
    for (const hit of root.textContent.toUpperCase().matchAll(/CHIP/g)) expect(root.textContent.toUpperCase().slice(hit.index - 6, hit.index)).toBe('BRAIN ');
    expect(Object.keys(PVP_BRAIN_CHIPS).sort()).toEqual(['jammer', 'kata', 'sonar', 'thermal']);
    expect(WIRE_BRAIN_CHIPS as readonly string[]).not.toContain('focus');
  });

  it('streaks: three slots with their keys, how far along, and the flash when one is earned', () => {
    const { hud, root } = makeHud();
    hud.setStreaks([
      { id: 'recon_drone', key: '5', progress: 1, ready: true }, { id: 'airstrike', key: '6', progress: 0.5, ready: false }, { id: 'tactical_nuke', key: '7', progress: 0.1, ready: false, active: true },
    ]);
    const cells = root.one('pvp-hud-streaks').all('pvp-hud-streak').filter(c => !c.classList.contains('pvp-hud-chip'));
    expect(cells.map(c => c.one('pvp-hud-streak-n').textContent)).toEqual(['[5] RECON', '[6] AIRSTRIKE', '[7] NUKE']);
    expect(cells[1].getAttribute('title')).toBe('Precision Airstrike');
    expect(cells.map(c => c.classList.contains('ready'))).toEqual([true, false, false]);
    expect(cells[0].classList.contains('flash')).toBe(true);
    expect(cells[2].classList.contains('active')).toBe(true);
    expect(cells[1].one('pvp-hud-streak-fill').style.transform).toBe('scaleX(0.500)');
    hud.update(1.1);
    expect(cells[0].classList.contains('flash')).toBe(false);
    expect(cells[0].classList.contains('ready')).toBe(true);
    hud.setStreaks([]);
    expect(cells.map(c => c.shown)).toEqual([false, false, false]);
  });

  it('pickup timers, running powerups, and the Tier 3 drop counting down', () => {
    const { hud, root } = makeHud();
    hud.setPickups(
      [{ tier: 2, name: 'ROCKET', seconds: 0, ready: true, inbound: false }, { tier: 3, name: 'LANCE', seconds: 15, ready: false, inbound: true }, { tier: 2, name: 'QUIVER', seconds: 62, ready: false, inbound: false }],
      { overchargeSec: 12.4, speedSec: 0 }, { name: 'Lance', seconds: 15, where: 'Mid Pit' },
    );
    const rows = root.one('pvp-hud-pickups').all('pvp-hud-pickup');
    expect(rows.map(r => r.children.map(c => c.textContent))).toEqual([['ON', 'OVERCHARGE', '12.4'], ['T2', 'ROCKET', 'UP'], ['T3', 'LANCE', '0:15'], ['T2', 'QUIVER', '1:02']]);
    expect(rows[2].classList.contains('t3') && rows[2].classList.contains('inbound')).toBe(true);
    const drop = root.one('pvp-hud-drop');
    expect(drop.shown).toBe(true);
    expect(drop.children.map(c => c.textContent)).toEqual(['ORBITAL DROP', 'LANCE INBOUND · MID PIT', '15s']);
    hud.update(6.5);
    expect(root.one('pvp-hud-drop-t').textContent).toBe('9s');
    hud.update(9);
    expect(drop.shown).toBe(false);
    hud.setPickups([], { overchargeSec: 0, speedSec: 8 }, null);
    expect(root.one('pvp-hud-pickups').all('pvp-hud-pickup').map(r => r.children[1].textContent)).toEqual(['SPEED']);
  });

  it('the hitmarker by what it hit, where damage came from, a notice, a prompt, the thermal tint and the white', () => {
    const marks: string[] = [];
    const { hud, root } = makeHud({ onHitMarker: kind => marks.push(kind) });
    const hit = root.one('pvp-hud-hit');
    for (const kind of ['body', 'head', 'kill', 'armor'] as const) {
      hud.hitmarker(kind);
      expect(hit.classList.contains(kind)).toBe(true);
      expect(hit.style.opacity).toBe('1');
    }
    expect(marks).toEqual(['body', 'head', 'kill', 'armor']);
    hud.update(1);
    expect(hit.style.opacity).toBe('0');
    hud.damageFrom(Math.PI / 2);
    const arcs = root.one('pvp-hud-dmg').children;
    expect(arcs).toHaveLength(4);
    expect(arcs.filter(a => a.style.transform === 'rotate(90.0deg)')).toHaveLength(1);
    hud.update(2);
    expect(arcs.every(a => a.style.opacity === '0' || a.style.opacity === undefined)).toBe(true);
    hud.notice('SONAR PINGED', true);
    expect(root.one('pvp-hud-notice').textContent).toBe('SONAR PINGED');
    expect(root.one('pvp-hud-notice').classList.contains('hot')).toBe(true);
    hud.update(4);
    expect(root.one('pvp-hud-notice').shown).toBe(false);
    hud.prompt('E', 'BOARD · JACKAL TECHNICAL');
    expect(root.one('pvp-hud-prompt').textContent).toBe('E BOARD · JACKAL TECHNICAL');
    hud.prompt('');
    expect(root.one('pvp-hud-prompt').shown).toBe(false);
    hud.setThermal(true);
    expect(root.one('pvp-hud-thermal').shown).toBe(true);
    hud.setFlash(0.5);
    expect(root.one('pvp-hud-flash').style.opacity).toBe('0.500');
  });
});

// ---------------------------------------------------------------------------------------------
// Vehicles and streak effects
// ---------------------------------------------------------------------------------------------

describe('PvpVehicleReplicas (vehicles.ts)', () => {
  const vehicle = (over: Record<string, unknown> = {}) => ({ id: 3, kind: 'jackal' as const, team: 1 as PvpTeam, flags: 0, hp: 900, pos: [20, 0, 0] as [number, number, number], vel: [10, 0, 0] as [number, number, number], quat: [0, 0, 0, 1] as [number, number, number, number], turretYaw: 0, turretPitch: 0, ...over });

  it.each([false, true])('reports one wreck across the event and snapshot (event first %s)', eventFirst => {
    let breaks = 0;
    const r = new PvpVehicleReplicas(new THREE.Scene(), { localSlot: 0, request() {}, engine: { onDestroyed: () => breaks++ } });
    const snap = (flags: number) => r.applySnapshot({ ...snapshot(flags + 1, 1000 + flags * 100, []), vehicles: [vehicle({ kind: 'frame', flags })] });
    const event = () => r.applyEvent({ op: 70, event: 'destroy', vehicle: 3, kind: 'frame', team: 1, slot: 0, seat: 0, pos: [20, 0, 0], timerMs: 0 });
    snap(0);
    if (eventFirst) event();
    snap(PVP_VEHICLE_FLAG.destroyed);
    if (!eventFirst) event();
    expect(breaks).toBe(1);
    r.dispose();
  });

  it('plays one Frame climb per pilot, including a hijack without an empty snapshot', () => {
    const r = new PvpVehicleReplicas(new THREE.Scene(), { localSlot: 0, request() {} });
    const snap = (time: number, slot: number) => r.applySnapshot({
      ...snapshot(time, time, slot < 0 ? [] : [player(slot, 1, [20, 0, 0], { vehicleSlot: 3, vehicleSeat: 0 })]),
      vehicles: [vehicle({ kind: 'frame' })],
    });
    snap(1000, 1);
    const v = r.get(3)!;
    r.update(DT, null, 1100);
    expect(v.boarding).toBe(0);
    r.update(1.2, null, 1150);
    expect(v.boarding).toBeGreaterThan(1);
    r.applyEvent({ op: 70, event: 'hijack', vehicle: 3, kind: 'frame', team: 2, slot: 2, seat: 0, pos: [20, 0, 0], timerMs: 0 });
    r.update(DT, null, 1160);
    expect(v.boarding).toBe(0);
    snap(1170, 2);
    r.update(DT, null, 1180);
    expect(v.boarding).toBe(DT);
    r.applyEvent({ op: 70, event: 'exit', vehicle: 3, kind: 'frame', team: 2, slot: 2, seat: 0, pos: [20, 0, 0], timerMs: 0 });
    r.update(DT, null, 1190);
    expect(v.boarding).toBe(-1);
    r.dispose();
  });

  it('moves a vehicle between snapshots, says what E would do, and asks the server for it', () => {
    const asks: string[] = [];
    const prompts: string[] = [];
    const seats: string[] = [];
    const scene = new THREE.Scene();
    const r = new PvpVehicleReplicas(scene, {
      localSlot: 0, request: (action, id, seat) => asks.push(`${action} ${id} ${seat}`), prompt: (key, text) => prompts.push(`${key}|${text}`),
      engine: { onLocalEnter: (v, seat) => seats.push(`in ${v.kind} ${seat}`), onLocalExit: (_v, why) => seats.push(`out ${why}`), onLocalSeat: (_v, seat) => seats.push(`seat ${seat}`) },
    });
    r.setLocal(0, 1, false);
    r.applySnapshot({ ...snapshot(1, 1000, [player(0, 1, [0, 0, 0])]), vehicles: [vehicle()] });
    r.applySnapshot({ ...snapshot(4, 1100, [player(0, 1, [0, 0, 0])]), vehicles: [vehicle({ pos: [21, 0, 0] })] });
    r.update(0, null, 1150);
    const v = r.get(3)!;
    expect(v.position.x).toBeCloseTo(20.5, 3);
    expect(v.model).not.toBeNull();
    expect(v.model!.position.x).toBeCloseTo(20.5, 3);
    expect(v.marking!.material).toBe((scene.getObjectByName('pvp-vehicle-3-jackal')!.children[1] as THREE.Mesh).material);
    // Beside it, on foot: its driver's seat is free and it is ours.
    const me = { pos: { x: 20.5, y: 0, z: 2.5 }, alive: true, usePressed: false, useHeld: false };
    r.update(DT, me, 1150);
    expect(r.prompt).toMatchObject({ action: 'enter', seat: 0, label: 'BOARD' });
    expect(prompts.at(-1)).toBe('E|BOARD · JACKAL TECHNICAL');
    r.update(DT, { ...me, usePressed: true }, 1150);
    expect(asks).toEqual(['enter 3 0']);
    // The server seats us: the game is told, and the stand-in gives way to the game's own vehicle.
    r.applySnapshot({ ...snapshot(5, 1133, [player(0, 1, [20, 0, 0], { vehicleSlot: 3, vehicleSeat: 0 })]), vehicles: [vehicle({ pos: [21, 0, 0] })] });
    expect(seats).toEqual(['in jackal 0']);
    expect(r.localVehicle).toBe(v);
    r.update(DT, me, 1250);
    expect(v.model!.visible).toBe(false);
    expect(r.prompt).toBeNull();
    expect(r.fireButtons(true, false)).toBe(PVP_BUTTON.fire);
    expect(r.nextSeat()).toBe(1);
    r.requestSeat(1);
    r.applyEvent({ op: 70, event: 'seat', vehicle: 3, kind: 'jackal', team: 1, slot: 0, seat: 1, pos: [21, 0, 0], timerMs: 0 });
    expect(seats.at(-1)).toBe('seat 1');
    // E in a seat gets out (not in the same breath as getting in).
    r.update(0.5, me, 1250);
    r.update(DT, { ...me, usePressed: true }, 1250);
    expect(asks.at(-1)).toBe('exit 3 1');
    r.applyEvent({ op: 70, event: 'exit', vehicle: 3, kind: 'jackal', team: 1, slot: 0, seat: 1, pos: [21, 0, 0], timerMs: 0 });
    expect(seats.at(-1)).toBe('out exit');
    expect(r.fireButtons(true, true)).toBe(0);
    r.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('team rules: a gunner seat, a hijack of a manned enemy hull held for its time, a quad taken at once', () => {
    const asks: string[] = [];
    const r = new PvpVehicleReplicas(new THREE.Scene(), { localSlot: 0, request: (action, id, seat) => asks.push(`${action} ${id} ${seat}`) });
    r.setLocal(0, 1, false);
    const snap = (crew: PvpPlayerSnapshot[], vehicles: ReturnType<typeof vehicle>[]) => ({ ...snapshot(1, 1000, [player(0, 1, [0, 0, 0]), ...crew]), vehicles });
    // Ours, with a friend driving: the roof gun is free.
    r.applySnapshot(snap([player(4, 1, [20, 0, 0], { vehicleSlot: 3 })], [vehicle()]));
    expect(vehiclePromptFor(r.get(3)!, 1, false)).toMatchObject({ action: 'enter', seat: 1, label: 'ENTER GUNNER' });
    // Theirs, with a driver: no seat, but the driver can be pulled out, and a tank takes holding.
    r.applySnapshot({ ...snap([player(5, 2, [20, 0, 0], { vehicleSlot: 6 })], [vehicle({ id: 6, kind: 'aegis', team: 2 })]), tick: 2, timeMs: 1033 });
    const tank = r.get(6)!;
    expect(vehiclePromptFor(tank, 1, false)).toMatchObject({ action: 'hijack', label: 'HIJACK' });
    expect(vehiclePromptFor(tank, 1, false)!.holdSec).toBeGreaterThan(1);
    const me = { pos: { x: 20, y: 0, z: tank.halfLength + 1 }, alive: true, usePressed: true, useHeld: true };
    r.update(0.5, me, 1200);
    expect(r.prompt!.progress).toBeGreaterThan(0.3);
    expect(asks).toEqual([]);
    r.update(0.5, me, 1200);
    r.update(0.5, me, 1200);
    expect(asks).toEqual(['hijack 6 0']);
    // An empty enemy hull is simply taken; a manned quad is taken with a press.
    r.applySnapshot({ ...snap([], [vehicle({ id: 6, kind: 'aegis', team: 2 })]), tick: 3, timeMs: 1066 });
    expect(vehiclePromptFor(r.get(6)!, 1, false)).toMatchObject({ action: 'enter', label: 'BOARD' });
    r.applySnapshot({ ...snap([player(5, 2, [20, 0, 0], { vehicleSlot: 8 })], [vehicle({ id: 8, kind: 'quad', team: 2 })]), tick: 4, timeMs: 1100 });
    expect(vehiclePromptFor(r.get(8)!, 1, false)).toMatchObject({ action: 'hijack', holdSec: 0 });
    // A wreck offers nothing.
    r.applySnapshot({ ...snap([], [vehicle({ id: 8, kind: 'quad', team: 2, flags: 1 })]), tick: 5, timeMs: 1133 });
    expect(vehiclePromptFor(r.get(8)!, 1, false)).toBeNull();
    r.dispose();
  });
});

describe('PvpStreakFx (streaks.ts)', () => {
  const event = (over: Record<string, unknown>) => ({ op: 72 as const, event: 'called' as const, streak: 'recon_drone' as const, owner: 0, team: 1 as PvpTeam, id: 9, pos: [0, 0, 0] as [number, number, number], durationMs: 12_000, ...over });

  it('never slows time: the scale is 1, a slowed clock is put back, and the check throws', () => {
    expect(PVP_ZERO_SLOWMO).toBe(true);
    expect(PVP_TIME_SCALE).toBe(1);
    const fx = new PvpStreakFx(new THREE.Scene());
    expect(fx.timeScale).toBe(1);
    expect(fx.isTimeScaleLocked()).toBe(true);
    let cleared = 0;
    const clock = { scale: 0.25, slowmo: 0.25, clearScales: () => { cleared++; } };
    expect(() => assertPvpRealTime(clock)).toThrow(/no slow motion/);
    expect(enforcePvpRealTime(clock)).toBe(true);
    expect(clock).toMatchObject({ scale: 1, slowmo: 1 });
    expect(cleared).toBe(1);
    expect(enforcePvpRealTime(clock)).toBe(false);
    expect(() => assertPvpRealTime(clock)).not.toThrow();
    // Every streak, start to finish, with the brain chip held down: the clock it was handed is never touched.
    fx.setLocal(0, 1, false);
    const ids = ['recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke'] as const;
    ids.forEach((streak, i) => fx.onEvent(event({ streak, id: 20 + i, owner: i % 2, team: (i % 2 ? 2 : 1) as PvpTeam, pos: [i * 10, 0, 0] })));
    expect(fx.active.size).toBe(9);
    const local = { origin: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1), alive: true, held: true };
    for (let i = 0; i < 20 * 30; i++) fx.update(DT, local, null);
    expect(clock.scale).toBe(1);
    expect(fx.timeScale).toBe(1);
    expect(count(fx.root, o => (o as THREE.Light).isLight === true)).toBe(0);
    fx.dispose();
  });

  it('a recon drone marks enemies for its side; a strafe runs the way the server says; the nuke whites the screen', () => {
    const said: string[] = [];
    const flashes: number[] = [];
    const blasts: number[][] = [];
    const fx = new PvpStreakFx(new THREE.Scene(), {
      notice: text => said.push(text), setFlash: a => flashes.push(a), playAudio: id => said.push(`~${id}`), explosion: (at, _r, streak) => { if (streak === 'airstrike') blasts.push([at.x, at.z]); },
    });
    fx.setLocal(0, 1, false);
    fx.onEvent(event({ event: 'earned', id: 0 }));
    expect(said).toContain('Recon Pulse Drone READY');
    fx.onEvent(event({}));
    expect(fx.reconActive).toBe(true);
    fx.onEvent(event({ event: 'ended' }));
    expect(fx.reconActive).toBe(false);
    // The other side's drone marks nobody for us.
    fx.onEvent(event({ id: 10, owner: 1, team: 2 }));
    expect(fx.reconActive).toBe(false);
    fx.onEvent(event({ id: 10, event: 'destroyed' }));
    expect(fx.active.size).toBe(0);

    // An airstrike on (0, 0), running toward +X: eight blasts, on that line.
    fx.onEvent(event({ id: 11, streak: 'airstrike', owner: 1, team: 2, pos: [0, 0, 0], durationMs: 8500 }));
    expect(said).toContain('ENEMY Precision Airstrike INBOUND');
    for (let i = 0; i < 60; i++) fx.update(DT);
    expect(blasts).toHaveLength(0);
    fx.onEvent(event({ id: 11, streak: 'airstrike', event: 'active', owner: 1, team: 2, pos: [10, 0, 0] }));
    for (let i = 0; i < 90; i++) fx.update(DT);
    expect(blasts).toHaveLength(8);
    expect(Math.max(...blasts.map(b => Math.abs(b[1])))).toBeLessThan(3);
    // The shared row (balance.ts `PVP_STRAFE_RUNS`), which the dedicated server drops its bombs on: eight, 7 m apart.
    expect(blasts[7][0] - blasts[0][0]).toBeCloseTo(7 * PVP_STRAFE_RUNS.airstrike.spacing, 3);

    fx.onEvent(event({ id: 12, streak: 'tactical_nuke', owner: 1, team: 2, durationMs: 20_000 }));
    expect(said).toContain('NOTICE OF SITE LIQUIDATION');
    for (let i = 0; i < 9 * 30; i++) fx.update(DT);
    expect(said.filter(s => s.startsWith('NOTICE OF SITE LIQUIDATION · '))).toHaveLength(9);
    expect(said.filter(s => s === '~pvp.nuke.siren').length).toBeGreaterThanOrEqual(9);
    expect(fx.flash).toBe(0);
    for (let i = 0; i < 45; i++) fx.update(DT);
    expect(Math.max(...flashes)).toBeGreaterThan(0.95);
    expect(Math.max(...flashes)).toBeLessThanOrEqual(1);
    fx.dispose();
  });

  it('the brain chips: Sonar pings a ring, Thermal toggles, Gun Kata charges, the Jammer cloaks; none is Focus', () => {
    const fired: string[] = [];
    const tint: boolean[] = [];
    const scene = new THREE.Scene();
    const players = new RemotePlayerManager(scene, { localSlot: 0 });
    players.setLocal(0, 1, false);
    players.applySnapshot(snapshot(1, 1000, [
      player(1, 2, [0, 0, -8]), player(2, 2, [0, 0, -30], { flags: F.alive | F.jammed }), player(3, 2, [0, 0, -60]), player(4, 1, [2, 0, -5]),
    ]));
    players.setServerTime(1100);
    players.update(0);
    const fx = new PvpStreakFx(scene, { onChip: (chip, charge) => fired.push(`${chip} ${charge}`), setThermal: on => tint.push(on) });
    fx.setLocal(0, 1, false);
    const local = { origin: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1), alive: true, held: false };
    const tap = (): void => { fx.update(DT, { ...local, held: true }, players); fx.update(DT, local, players); };

    fx.setChip('sonar');
    tap();
    expect(fired).toEqual(['sonar 1']);
    // Inside 35 m and not jammed: shown. Jammed, or out of reach: not.
    expect(players.isTagged(players.get(1)!)).toBe(true);
    expect(players.isTagged(players.get(2)!)).toBe(false);
    expect(players.isTagged(players.get(3)!)).toBe(false);
    expect(fx.hudChip()).toMatchObject({ id: 'sonar', active: true });
    expect(fx.hudChip().cooldown).toBeGreaterThan(0.9);
    tap();
    expect(fired).toHaveLength(1);

    fx.setChip('thermal');
    tap();
    expect(fx.thermalOn).toBe(true);
    tap();
    expect(fx.thermalOn).toBe(false);
    expect(tint).toEqual([true, false]);
    expect(fired).toHaveLength(1);

    fx.setChip('kata');
    fx.resetChip();
    for (let i = 0; i < 20; i++) fx.update(DT, { ...local, held: true }, players);
    expect(fx.chipCharge).toBeGreaterThan(0.6);
    expect(fx.kataTargets.map(p => p.slot)).toEqual([1]);
    // Let go early: nothing fires and nothing is spent.
    fx.update(DT, local, players);
    expect(fx.chipCharge).toBe(0);
    expect(fx.chipCooldown).toBe(0);
    for (let i = 0; i < 30; i++) fx.update(DT, { ...local, held: true }, players);
    expect(fired).toEqual(['sonar 1', 'kata 1']);
    expect(fx.chipCooldown).toBeGreaterThan(20);

    fx.setChip('jammer');
    fx.resetChip();
    fx.update(DT, local, players);
    tap();
    expect(fx.jammerActive).toBe(true);
    expect(fired.at(-1)).toBe('jammer 1');
    for (let i = 0; i < 8 * 30; i++) fx.update(DT, local, players);
    expect(fx.jammerActive).toBe(false);

    fx.setChip('focus' as never);
    expect(fx.chip).toBe('jammer');
    expect(fx.timeScale).toBe(1);
    fx.dispose();
    players.dispose();
  });
});

// ---------------------------------------------------------------------------------------------
// The Quick Host's rules
// ---------------------------------------------------------------------------------------------

interface Rig { auth: PvpMatchAuthority; out: { to: number; msg: S2CMessage }[]; a: number; b: number }

function rig(mode: PvpModeId, options: Partial<ConstructorParameters<typeof PvpMatchAuthority>[0]> = {}): Rig {
  const out: Rig['out'] = [];
  const auth = new PvpMatchAuthority({ mapId: 'test_arena', layout: ARENA, mode, warmupSec: 0, random: mulberry32(11), ...options });
  auth.emit = (to, msg) => { if (msg.op !== S2C_SNAPSHOT) out.push({ to, msg }); };
  const a = (auth.join('ALPHA') as { slot: number }).slot;
  const b = (auth.join('BRAVO') as { slot: number }).slot;
  auth.step(400);
  return { auth, out, a, b };
}
const inputOf = (auth: PvpMatchAuthority, pos: readonly number[], buttons = 0, yaw = 0): C2SMessage => ({
  op: C2S_INPUT, seq: 0, tick: auth.tick, buttons, moveX: 0, moveZ: 0, pos: [pos[0], pos[1], pos[2]], vel: [0, 0, 0], yaw, pitch: 0, flags: 0, weaponId: null,
});
/** Stands a player somewhere, as their own client would report it. */
function put(auth: PvpMatchAuthority, slot: number, pos: readonly number[], buttons = 0): void {
  auth.place(slot, pos);
  auth.handle(slot, inputOf(auth, pos, buttons));
}
/** The SMG of the loadout a player has before they choose one, mods and all. */
const SMG = pvpModdedStats('smg', PVP_PRESETS[0].rifleMods);
const run = (auth: PvpMatchAuthority, seconds: number): void => { for (let i = 0; i < Math.round(seconds * 30); i++) auth.step(); };
const shoot = (auth: PvpMatchAuthority, slot: number, from: readonly number[], at: readonly number[], tick = auth.tick): void => {
  const d = [at[0] - from[0], at[1] - from[1], at[2] - from[2]];
  const n = Math.hypot(d[0], d[1], d[2]);
  auth.handle(slot, { op: C2S_FIRE, seq: 1, tick, weaponId: 'smg', origin: [from[0], from[1], from[2]], dir: [d[0] / n, d[1] / n, d[2] / n], pelletSeed: 1, alt: false, charge: 0 });
};

describe('PvpMatchAuthority (p2pHost.ts): the eight modes', () => {
  it('seats eight, gives the two sides alternately, and spawns each on its own side', () => {
    const { auth, a, b } = rig('tdm');
    expect([auth.view(a)!.team, auth.view(b)!.team]).toEqual([1, 2]);
    expect(auth.view(a)!.alive && auth.view(b)!.alive).toBe(true);
    expect(auth.view(a)!.pos).toEqual([0, 0, 0]);
    expect(auth.view(b)!.pos).toEqual([0, 0, -10]);
    expect(auth.view(a)!.hp).toBe(PVP_PLAYER_MAX_HP);
    for (let i = 0; i < 6; i++) expect('slot' in auth.join(`P${i}`)).toBe(true);
    expect(auth.join('NINTH')).toEqual({ error: 'server_full' });
    expect(auth.join('   ')).toEqual({ error: 'bad_name' });
    expect(auth.players.size).toBe(PVP_P2P_MAX_PLAYERS);
    expect(auth.info()).toMatchObject({ players: 8, maxPlayers: 8, mode: 'tdm', mapId: 'test_arena', tickRate: 30 });
  });

  it('lets Quick Host pilots duel from both arms, break stance and boost sideways', () => {
    const positions: Vec3[] = [[0, 0, 0], [0, 0, -22]];
    const layout: PvpMapLayout = {
      ...ARENA, vehiclesEnabled: true,
      vehiclePads: positions.map((pos, i) => ({ pos, id: 'bay' + i, yaw: i * Math.PI, vehicle: 'frame', team: 0, respawnSec: 3 })),
    };
    const { auth, a, b } = rig('tdm', { layout });
    Object.assign(auth.players.get(a)!.loadout.frameLoadout, { leftArm: 'rotaryL', rightArm: 'cannonR' });
    const shots = new Set<string>();
    const poses: S2CSnapshot[] = [];
    auth.emit = (_slot, msg) => {
      if (msg.op === S2C_SNAPSHOT) poses.push(msg);
      if (msg.op === S2C_HIT_CONFIRM) shots.add(msg.source);
    };
    for (const [i, slot] of [a, b].entries()) {
      put(auth, slot, positions[i]);
      auth.handle(slot, { op: C2S_VEHICLE_REQ, action: 'enter', vehicle: i, seat: 0 });
      expect(auth.players.get(slot)?.vehicle).toBe(i);
    }
    auth.handle(a, inputOf(auth, positions[0], PVP_BUTTON.fire | PVP_BUTTON.alt));
    auth.handle(b, inputOf(auth, positions[1], 0, Math.PI));
    run(auth, 2.5);
    expect(shots).toContain('frame_light');
    expect(shots).toContain('frame_heavy');
    expect(poses.some(s => s.vehicles[1].flags & PVP_VEHICLE_FLAG.staggered)).toBe(true);
    const dash = inputOf(auth, positions[0], PVP_BUTTON.dash);
    if (dash.op === C2S_INPUT) dash.moveX = 1;
    auth.handle(a, dash);
    run(auth, 0.2);
    expect(poses.at(-1)!.vehicles[0].pos[0]).toBeGreaterThan(4);
  });

  it('rules on a shot against where the target was when the shooter saw them, and no further back than 250 ms', () => {
    const { auth, out, a, b } = rig('tdm');
    put(auth, a, [0, 0, 0]);
    put(auth, b, [0, 0, -10]);
    run(auth, 2.2);
    const eye = [0, 1.62, 0], chest = [0, 1.2, -10];
    const hits = (): number => out.filter(o => o.msg.op === S2C_HIT_CONFIRM).length;
    shoot(auth, a, eye, chest);
    expect(hits()).toBe(1);
    const first = out.find(o => o.msg.op === S2C_HIT_CONFIRM)!.msg as Extract<S2CMessage, { op: typeof S2C_HIT_CONFIRM }>;
    // The default kit's SMG wears mods, and the host's damage is the modded gun's.
    expect(first).toMatchObject({ victim: b, zone: 'torso', source: 'smg', damage: Math.round(SMG.damage) });
    expect(auth.view(b)!.hp).toBeCloseTo(PVP_PLAYER_MAX_HP - SMG.damage, 5);
    // Too soon after the last shot: the gun's own rate refuses it.
    shoot(auth, a, eye, chest);
    expect(hits()).toBe(1);
    run(auth, 0.2);
    // The target steps five metres aside. A shot at where they were, by a shooter who had not seen the step yet, lands.
    auth.handle(b, inputOf(auth, [5, 0, -10]));
    auth.step();
    shoot(auth, a, eye, chest, auth.tick - 1);
    expect(hits()).toBe(2);
    // Half a second on, the same shot at the same empty place, claiming a tick from long ago: it misses.
    run(auth, 0.5);
    shoot(auth, a, eye, chest, auth.tick - 40);
    expect(hits()).toBe(2);
    shoot(auth, a, eye, [5, 1.2, -10]);
    run(auth, 0.2);
    shoot(auth, a, eye, [5, 1.6, -10]);
    expect(hits()).toBe(3);
    // A teammate is not hurt, a spawn shield is not pierced, and a gun nobody issued does not fire.
    const c = (auth.join('CHARLIE') as { slot: number }).slot;
    auth.step(400);
    expect(auth.view(c)!.team).toBe(1);
    put(auth, c, [3, 0, -6]);
    run(auth, 2.2);
    run(auth, 0.2);
    shoot(auth, a, eye, [3, 1.2, -6]);
    expect(auth.view(c)!.hp).toBe(PVP_PLAYER_MAX_HP);
    auth.handle(a, { op: C2S_FIRE, seq: 9, tick: auth.tick, weaponId: 'lance', origin: [0, 1.62, 0], dir: [0, 0, -1], pelletSeed: 1, alt: false, charge: 0 });
    expect(auth.view(b)!.alive).toBe(true);
  });

  it('TDM: a kill is a point, a death cam and a respawn three seconds on', () => {
    const { auth, out, a, b } = rig('tdm', { scoreLimit: 2 });
    put(auth, a, [0, 0, 0]);
    put(auth, b, [0, 0, -10]);
    run(auth, 2.2);
    for (let i = 0; i < 12 && auth.view(b)!.alive; i++) { shoot(auth, a, [0, 1.62, 0], [0, 1.2, -10]); run(auth, 0.1); }
    expect(auth.view(b)!.alive).toBe(false);
    expect([auth.scoreA, auth.scoreB]).toEqual([1, 0]);
    const feed = out.find(o => o.msg.op === 68)!.msg as Extract<S2CMessage, { op: 68 }>;
    expect(feed.kill).toMatchObject({ killer: a, victim: b, source: 'smg' });
    expect(feed.kill.flags & PVP_KILL_FLAG.firstBlood).toBe(PVP_KILL_FLAG.firstBlood);
    const cam = out.find(o => o.msg.op === 75 && o.to === b)!.msg as Extract<S2CMessage, { op: 75 }>;
    expect(cam.info).toMatchObject({ killer: a, source: 'smg', killerHp: 150, brainChip: 'sonar' });
    expect(cam.info.respawnMs).toBeGreaterThan(2500);
    expect(cam.info.damage[0]).toMatchObject({ source: 'smg', hits: Math.ceil(PVP_PLAYER_MAX_HP / SMG.damage), amount: PVP_PLAYER_MAX_HP });
    expect(auth.scoreboard().find(r => r.slot === a)).toMatchObject({ kills: 1, score: 100, streak: 1 });
    run(auth, 2.5);
    expect(auth.view(b)!.alive).toBe(false);
    run(auth, 0.7);
    expect(auth.view(b)!.alive).toBe(true);
    expect(auth.view(b)!.hp).toBe(PVP_PLAYER_MAX_HP);
    expect(auth.phase).toBe('live');
  });

  it('FFA: no sides, the first to the limit takes it, and the vote picks what is next', () => {
    const changed: string[] = [];
    const { auth, out, a, b } = rig('ffa', { scoreLimit: 1, onMapChange: (map, mode) => changed.push(`${map} ${mode}`) });
    expect([auth.view(a)!.team, auth.view(b)!.team]).toEqual([0, 0]);
    put(auth, a, [0, 0, 0]);
    put(auth, b, [0, 0, -10]);
    run(auth, 2.2);
    for (let i = 0; i < 12 && auth.view(b)!.alive; i++) { shoot(auth, a, [0, 1.62, 0], [0, 1.2, -10]); run(auth, 0.1); }
    expect(auth.phase).toBe('postmatch');
    expect(auth.winnerSlot).toBe(a);
    const vote = out.find(o => o.msg.op === S2C_VOTE_STATE)!.msg as Extract<S2CMessage, { op: typeof S2C_VOTE_STATE }>;
    expect(vote.open).toBe(true);
    expect(vote.options).toHaveLength(3);
    expect(vote.timeLeftMs).toBe(15_000);
    auth.handle(a, { op: C2S_VOTE, vote: vote.vote, choice: 1 });
    auth.handle(b, { op: C2S_VOTE, vote: vote.vote, choice: 1 });
    const tallied = out.filter(o => o.msg.op === S2C_VOTE_STATE).at(-1)!.msg as typeof vote;
    expect(tallied.options.map(o => o.votes)).toEqual([0, 2, 0]);
    run(auth, 15.2);
    expect(auth.phase).toBe('live');
    expect(auth.mapId).toBe(vote.options[1].mapId);
    expect(auth.mode).toBe(vote.options[1].mode);
    expect(changed).toEqual([`${vote.options[1].mapId} ${vote.options[1].mode}`]);
    expect(auth.scoreboard().every(r => r.kills === 0)).toBe(true);
  });

  it('KOTH: taking the hill, then a second a second for holding it alone', () => {
    const { auth, a, b } = rig('koth');
    const hill = auth.objectiveStates()[0];
    expect(hill).toMatchObject({ kind: 'hill', id: 2, owner: 0 });
    put(auth, a, CP[2]);
    run(auth, 2.2);
    expect(auth.objectiveStates()[0].owner).toBe(1);
    run(auth, 3);
    expect(auth.scoreA).toBeGreaterThan(2.5);
    expect(auth.scoreB).toBe(0);
    // Both on it: nobody is paid.
    put(auth, b, CP[2]);
    const held = auth.scoreA;
    run(auth, 2);
    expect(auth.objectiveStates()[0].contested).toBe(true);
    expect(auth.scoreA).toBeCloseTo(held, 5);
    expect(auth.view(a)!.objective).toBe(200);
  });

  it('5-CP: only the front point opens, and taking it moves the front', () => {
    const { auth, a, b } = rig('cp5');
    let pts = auth.objectiveStates();
    expect(pts.map(p => p.owner)).toEqual([1, 1, 0, 2, 2]);
    expect(pts.map(p => p.locked)).toEqual([true, true, false, true, true]);
    // A locked point cannot be taken.
    put(auth, b, CP[1]);
    run(auth, 2.5);
    expect(auth.objectiveStates()[1].owner).toBe(1);
    put(auth, b, [0, 0, -10]);
    put(auth, a, CP[2]);
    run(auth, 1);
    expect(auth.objectiveStates()[2]).toMatchObject({ capturer: 1, owner: 0 });
    expect(auth.objectiveStates()[2].progress).toBeCloseTo(0.5, 1);
    run(auth, 1.2);
    pts = auth.objectiveStates();
    expect(pts.map(p => p.owner)).toEqual([1, 1, 1, 2, 2]);
    // The Syndicate's next is D; the Directorate's way back is C.
    expect(pts.map(p => p.locked)).toEqual([true, true, false, false, true]);
    for (const i of [3, 4]) { put(auth, a, CP[i]); run(auth, 2.2); }
    expect(auth.scoreA).toBe(1);
    expect(auth.phase).toBe('round_end');
    run(auth, 4.2);
    expect(auth.phase).toBe('live');
    expect(auth.round).toBe(2);
    expect(auth.objectiveStates().map(p => p.owner)).toEqual([1, 1, 0, 2, 2]);
  });

  it('Attack / Defend: the attackers take the sectors in order and each one buys time', () => {
    const { auth, b } = rig('attack_defend');
    expect(auth.objectiveStates().map(p => p.owner)).toEqual([1, 1, 1, 1, 1]);
    expect(auth.objectiveStates().map(p => p.locked)).toEqual([false, true, true, true, true]);
    expect(auth.scoreLimit).toBe(5);
    const before = auth.timeLeftMs;
    put(auth, b, CP[0]);
    run(auth, 2.2);
    expect(auth.objectiveStates().map(p => p.owner)).toEqual([2, 1, 1, 1, 1]);
    expect(auth.objectiveStates().map(p => p.locked)).toEqual([true, false, true, true, true]);
    expect(auth.scoreB).toBe(1);
    expect(auth.timeLeftMs).toBeGreaterThan(before + 200_000);
    // The clock runs out with one sector taken: the sides swap for the second half.
    run(auth, auth.timeLeftMs / 1000 + 0.5);
    expect(auth.phase).toBe('halftime');
    run(auth, 4.2);
    expect(auth.phase).toBe('live');
    expect(auth.objectiveStates().map(p => p.owner)).toEqual([2, 2, 2, 2, 2]);
  });

  it('Conquest: tickets, a point taken along the lattice, and the smaller holding bleeding', () => {
    const { auth, a, b } = rig('conquest', { scoreLimit: 40 });
    expect([auth.scoreA, auth.scoreB]).toEqual([40, 40]);
    expect(auth.objectiveStates().map(p => p.owner)).toEqual([1, 0, 0, 0, 2]);
    // Open: what a side that does not hold it can reach along the lattice. B from A, D from E; C from nowhere yet.
    expect(auth.objectiveStates().map(p => p.locked)).toEqual([true, false, true, false, true]);
    // The Directorate cannot walk onto B: nothing it holds is joined to it.
    put(auth, b, CP[1]);
    run(auth, 2.5);
    expect(auth.objectiveStates()[1].owner).toBe(0);
    put(auth, b, [0, 0, -10]);
    put(auth, a, CP[1]);
    run(auth, 2.2);
    expect(auth.objectiveStates()[1].owner).toBe(1);
    expect(auth.objectiveStates()[2].locked).toBe(false);
    run(auth, 10);
    expect(auth.scoreA).toBe(40);
    expect(auth.scoreB).toBeLessThanOrEqual(36);
    run(auth, 80);
    expect(auth.phase).toBe('postmatch');
    expect(auth.winner).toBe(1);
  });

  it('CTF: taken, dropped where the carrier falls, picked up again and brought home', () => {
    const { auth, a, b } = rig('ctf');
    expect(auth.objectiveStates().map(o => [o.kind, o.owner, o.carrier])).toEqual([['flag', 1, PVP_NO_SLOT], ['flag', 2, PVP_NO_SLOT]]);
    put(auth, a, [30, 0, -40]);
    run(auth, 0.2);
    expect(auth.objectiveStates()[1].carrier).toBe(a);
    put(auth, a, [10, 0, -20]);
    run(auth, 0.2);
    expect(auth.objectiveStates()[1].pos).toEqual([10, 0, -20]);
    // The carrier is shot: the flag lies there on a timer.
    put(auth, b, [10, 0, -30]);
    run(auth, 2.2);
    for (let i = 0; i < 12 && auth.view(a)!.alive; i++) { shoot(auth, b, [10, 1.62, -30], [10, 1.2, -20]); run(auth, 0.1); }
    expect(auth.view(a)!.alive).toBe(false);
    let flag = auth.objectiveStates()[1];
    expect(flag.carrier).toBe(PVP_NO_SLOT);
    expect(flag.pos).toEqual([10, 0, -20]);
    expect(flag.timerMs).toBeGreaterThan(15_000);
    // Its own side touches it: home.
    put(auth, b, [10, 0, -20]);
    run(auth, 0.2);
    flag = auth.objectiveStates()[1];
    expect(flag.pos).toEqual([30, 0, -40]);
    expect(flag.timerMs).toBe(0);
    // Five seconds for the dead in a mode that spawns in waves.
    put(auth, b, [0, 0, -10]);
    run(auth, 5.2);
    expect(auth.view(a)!.alive).toBe(true);
    put(auth, a, [30, 0, -40]);
    run(auth, 0.2);
    put(auth, a, [30, 0, 0]);
    run(auth, 0.2);
    expect([auth.scoreA, auth.scoreB]).toEqual([1, 0]);
    expect(auth.objectiveStates()[1]).toMatchObject({ carrier: PVP_NO_SLOT, pos: [30, 0, -40] });
    expect(auth.view(a)!.objective).toBe(200);
  });

  it('Demolition: one life, a plant held for three seconds, a fuse, a defuse', () => {
    const { auth, a, b } = rig('demolish', { scoreLimit: 3 });
    // The Directorate attacks. Holding E on a site for three seconds plants.
    put(auth, b, [-30, 0, 0], PVP_BUTTON.use);
    run(auth, 1.5);
    expect(auth.objectiveStates()[0].progress).toBeCloseTo(0.5, 1);
    expect(auth.objectiveStates()[0].owner).toBe(0);
    run(auth, 1.7);
    let site = auth.objectiveStates()[0];
    expect(site.owner).toBe(2);
    expect(site.timerMs).toBeGreaterThan(34_000);
    expect(auth.objectiveStates()[1].locked).toBe(true);
    // A defender on the bomb with E held for five takes it apart, and takes the round.
    put(auth, b, [0, 0, -10]);
    put(auth, a, [-30, 0, 0], PVP_BUTTON.use);
    run(auth, 4);
    site = auth.objectiveStates()[0];
    expect(site.contested).toBe(true);
    expect(auth.phase).toBe('live');
    run(auth, 1.2);
    expect(auth.phase).toBe('round_end');
    expect([auth.scoreA, auth.scoreB]).toEqual([1, 0]);
    run(auth, 4.2);
    expect(auth.round).toBe(2);
    // This time nobody defuses: the fuse runs out and it is the attackers' round.
    put(auth, a, [0, 0, 0]);
    put(auth, b, [-30, 0, -20], PVP_BUTTON.use);
    run(auth, 3.2);
    expect(auth.objectiveStates()[1].owner).toBe(2);
    put(auth, b, [0, 0, -10]);
    run(auth, 35.5);
    expect([auth.scoreA, auth.scoreB]).toEqual([1, 1]);
    run(auth, 4.2);
    // One life a round: whoever dies stays down, and the last side standing takes it.
    put(auth, a, [0, 0, 0]);
    put(auth, b, [0, 0, -10]);
    run(auth, 2.2);
    for (let i = 0; i < 12 && auth.view(b)!.alive; i++) { shoot(auth, a, [0, 1.62, 0], [0, 1.2, -10]); run(auth, 0.1); }
    expect(auth.view(b)!.alive).toBe(false);
    expect(auth.view(b)!.respawnAt).toBe(Infinity);
    expect([auth.scoreA, auth.scoreB]).toEqual([2, 1]);
  });

  it('pads: a power weapon is handed over once, two at most, and dropped where its carrier dies', () => {
    const { auth, out, a, b } = rig('tdm');
    const states = (): PvpPickupState[] => auth.pickupStates();
    expect(states().map(s => [s.kind, s.state, s.weapon ?? s.capsule])).toEqual([
      ['weapon', 'ready', 'awl'], ['weapon', 'ready', 'rocket'], ['orbital', 'respawning', 'lance'],
      ['capsule', 'ready', 'health'], ['capsule', 'ready', 'armor'], ['capsule', 'ready', 'ammo'], ['capsule', 'ready', 'overcharge'], ['capsule', 'ready', 'speed'],
    ]);
    // From across the map: no.
    auth.handle(a, { op: 7, kind: 'weapon', id: 0 });
    expect(auth.view(a)!.carried.size).toBe(0);
    put(auth, a, [5, 0, 0]);
    auth.handle(a, { op: 7, kind: 'weapon', id: 0 });
    expect([...auth.view(a)!.carried]).toEqual([['awl', 10]]);
    expect(states()[0]).toMatchObject({ state: 'respawning', timerMs: 45_000 });
    auth.handle(a, { op: 7, kind: 'weapon', id: 0 });
    expect(auth.view(a)!.carried.get('awl')).toBe(10);
    put(auth, a, [8, 0, 6]);
    auth.handle(a, { op: 7, kind: 'weapon', id: 1 });
    expect(auth.view(a)!.carried.size).toBe(2);
    // The armor capsule; the health one is refused at full health.
    put(auth, a, [-9, 0, 6]);
    auth.handle(a, { op: 7, kind: 'capsule', id: 1 });
    expect(auth.view(a)!.armor).toBe(50);
    put(auth, a, [-6, 0, 6]);
    auth.handle(a, { op: 7, kind: 'capsule', id: 0 });
    expect(states()[3].state).toBe('ready');
    // The Tier 3 pod: a full wait, then fifteen seconds of warning, then it is down.
    run(auth, 119.5);
    expect(states()[2].state).toBe('respawning');
    run(auth, 1);
    expect(states()[2]).toMatchObject({ kind: 'orbital', state: 'telegraph', weapon: 'lance' });
    expect(states()[2].timerMs).toBeGreaterThan(14_000);
    run(auth, 15);
    expect(states()[2].state).toBe('ready');
    expect(states()[0].state).toBe('ready');
    // A third power weapon is refused; the carrier dies and both lie where they fell.
    put(auth, a, [12, 0, -5]);
    auth.handle(a, { op: 7, kind: 'orbital', id: 2 });
    expect(auth.view(a)!.carried.size).toBe(2);
    expect(out.some(o => o.to === a && o.msg.op === 77 && o.msg.text === 'POWER WEAPON SLOTS FULL')).toBe(true);
    put(auth, b, [12, 0, -15]);
    run(auth, 2.2);
    for (let i = 0; i < 20 && auth.view(a)!.alive; i++) { shoot(auth, b, [12, 1.62, -15], [12, 1.2, -5]); run(auth, 0.1); }
    expect(auth.view(a)!.alive).toBe(false);
    const dropped = states().filter(s => s.kind === 'dropped');
    expect(dropped.map(d => [d.weapon, d.ammo]).sort()).toEqual([['awl', 10], ['rocket', 4]]);
    expect(dropped[0].pos).toEqual([12, 0, -5]);
    expect(dropped[0].timerMs).toBeGreaterThan(15_000);
    auth.handle(b, inputOf(auth, [12, 0, -5]));
    auth.handle(b, { op: 7, kind: 'dropped', id: dropped[0].id });
    expect(auth.view(b)!.carried.size).toBe(1);
    run(auth, 21);
    expect(states().filter(s => s.kind === 'dropped')).toHaveLength(0);
  });

  it('streaks: earned by score, called once, an airstrike that kills along its lane, a nuke that ends the match', () => {
    const { auth, out, a, b } = rig('tdm');
    const events = (): string[] => out.filter(o => o.msg.op === 72).map(o => { const m = o.msg as Extract<S2CMessage, { op: 72 }>; return `${m.event} ${m.streak}`; });
    auth.handle(a, { op: 9, streak: 'airstrike', target: [0, 0, -10], yaw: 0 });
    expect(events()).toEqual(['denied airstrike']);
    auth.grantStreak(a, 'airstrike');
    put(auth, a, [0, 0, 30]);
    put(auth, b, [0, 0, -10]);
    run(auth, 2.2);
    auth.handle(a, { op: 9, streak: 'airstrike', target: [0, 0, -10], yaw: 0 });
    expect(events().slice(1)).toEqual(['earned airstrike', 'called airstrike']);
    auth.handle(a, { op: 9, streak: 'airstrike', target: [0, 0, -10], yaw: 0 });
    expect(events().at(-1)).toBe('denied airstrike');
    run(auth, 2.4);
    expect(auth.view(b)!.alive).toBe(true);
    // The warning's last tenth, 0.8 s for the first bomb to fall, then eight of them 0.3 s apart (`PVP_STRAFE_RUNS`).
    run(auth, 4);
    expect(auth.view(b)!.alive).toBe(false);
    expect(events()).toContain('active airstrike');
    expect(events()).toContain('ended airstrike');
    const feed = out.filter(o => o.msg.op === 68).at(-1)!.msg as Extract<S2CMessage, { op: 68 }>;
    expect(feed.kill).toMatchObject({ killer: a, victim: b, source: 'airstrike' });
    // A kill from the air earns 25 toward the next thing, not 100.
    expect(auth.view(a)!.streakScore).toBe(25);
    // The nuke: ten seconds, then the other side is gone and the match is this side's.
    run(auth, 3.5);
    expect(auth.view(b)!.alive).toBe(true);
    auth.grantStreak(a, 'tactical_nuke');
    auth.handle(a, { op: 9, streak: 'tactical_nuke', target: [0, 0, 0], yaw: 0 });
    run(auth, 9.5);
    expect(auth.phase).toBe('live');
    run(auth, 1);
    expect(auth.phase).toBe('postmatch');
    expect(auth.winner).toBe(1);
    expect(auth.view(b)!.alive).toBe(false);
  });

  it('bots fill the seats the host asked for, fight, and give them up as people join', () => {
    const auth = new PvpMatchAuthority({ mapId: 'test_arena', layout: ARENA, mode: 'tdm', warmupSec: 0, minPlayers: 4, random: mulberry32(5), botAimError: 0.005 });
    auth.backfill();
    expect(auth.bots).toBe(4);
    expect(auth.scoreboard().filter(r => r.bot).map(r => r.team).sort()).toEqual([1, 1, 2, 2]);
    run(auth, 25);
    expect(auth.scoreA + auth.scoreB).toBeGreaterThan(0);
    expect(auth.scoreboard().every(r => Number.isFinite(r.score))).toBe(true);
    const joined = auth.join('ALPHA') as { slot: number };
    expect(auth.humans).toBe(1);
    expect(auth.bots).toBe(3);
    auth.leave(joined.slot);
    expect(auth.bots).toBe(4);
  });
});

// ---------------------------------------------------------------------------------------------
// The session against a Quick Host: connect, kit, fire, confirm, kill, death cam, respawn, call-in
// ---------------------------------------------------------------------------------------------

interface Seat {
  session: PvpSession;
  log: string[];
  state: PvpLocalState;
  clock: { scale: number; slowmo: number; clearScales(): void };
  calls: Record<string, unknown[][]>;
}

function seat(make: (bridge: Partial<PvpEngineBridge>, onMessage: (msg: S2CMessage) => void) => PvpSession, weapon: 'harrow' | 'smg'): Seat {
  const log: string[] = [];
  const calls: Record<string, unknown[][]> = {};
  const note = (name: string, ...args: unknown[]): void => { (calls[name] ??= []).push(args); };
  const state: PvpLocalState = { pos: [50, 0, 50], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: pvpLocalFlags({}), weaponId: weapon, buttons: 0, moveX: 0, moveZ: 0 };
  const clock = { scale: 1, slowmo: 1, clearScales() { this.scale = 1; } };
  const bridge: Partial<PvpEngineBridge> = {
    applyLocalLoadout: l => note('loadout', l.name, l.rifle),
    respawnLocalPlayer: (pos, yaw, l) => { note('respawn', [...pos], yaw, l.name); state.pos = [pos[0], pos[1], pos[2]]; state.yaw = yaw; },
    teleportLocalPlayer: (pos, yaw) => { note('teleport', [...pos]); state.pos = [pos[0], pos[1], pos[2]]; state.yaw = yaw; },
    applyLocalImpulse: (v, kind) => note('impulse', [...v], kind),
    applyLocalDamage: d => note('damage', d.damage, d.hp, d.attacker, d.source),
    killLocalPlayer: kill => { note('killed', kill?.killer, kill?.source); log.push('killed'); },
    spawnImpactFx: (kind, pos) => { note('impact', kind, [...pos]); log.push(`impact ${kind}`); },
    spawnGoreBurst: b => note('gore', b.slot, b.position.toArray(), b.impulse.toArray(), b.source),
    playAudio: id => note('audio', id),
    openLoadoutOverlay: () => note('overlay'),
    onMapChange: (map, mode, layout) => note('map', map, mode, layout?.mapId ?? null),
    grantWeapon: (w, ammo) => note('grant', w, ammo),
    revokeWeapon: w => note('revoke', w),
    applyCapsule: (kind, seconds) => note('capsule', kind, seconds),
    setLocalVitals: (hp, armor) => note('vitals', hp, armor),
    time: clock,
  };
  const session = make(bridge, msg => { if (msg.op === S2C_HIT_CONFIRM) log.push(`confirm ${msg.zone}`); });
  return { session, log, state, clock, calls };
}

describe('PvpSession on a Quick Host (client.ts + p2pHost.ts)', () => {
  it.each(['pickup first', 'snapshot first'])('keeps the requested swap and remaining ammo with %s', order => {
    const host = new PvpP2pHost({ mapId: 'test_arena', layout: ARENA, mode: 'tdm', warmupSec: 0 });
    const { session, state, calls } = seat(bridge => new PvpSession({
      link: host.connectLocal({ name: 'ALPHA' }, { pingIntervalMs: 0 }), scene: new THREE.Scene(), hud: null, bridge, layoutOf: () => ARENA,
    }), 'harrow');
    try {
      session.connect();
      host.authority.emit(session.slot, snapshot(1, 33, [player(session.slot, session.team, [0, 0, 0])]), false);
      expect(session.alive).toBe(true);
      session.carried.add('awl');
      session.carried.add('rocket');
      state.weaponId = 'rocket';
      const drop: PvpPickupState = { id: 42, kind: 'dropped', state: 'ready', pos: [0, 0, 0], weapon: 'lance', ammo: 2, timerMs: 5000, capsule: null };
      const send = (msg: S2CMessage) => host.authority.emit(session.slot, msg, false);
      send({ op: S2C_PICKUP_STATE, pickups: [drop] });
      session.setKeys({ useHeld: true });
      session.update(DT, state);
      state.weaponId = 'awl'; // Switched while the server's replies were in flight.
      const gone = () => send({ op: S2C_PICKUP_STATE, pickups: [{ ...drop, state: 'gone', ammo: 0, timerMs: 0 }] });
      if (order === 'pickup first') gone();
      send(snapshot(2, 66, [player(session.slot, session.team, [0, 0, 0], { weaponId: 'lance' })]));
      if (order === 'snapshot first') gone();
      expect(calls.revoke).toEqual([['rocket']]);
      expect(calls.grant).toEqual([['lance', 2]]);
    } finally {
      session.dispose();
      host.close();
    }
  });

  it('plays a match end to end through memory, frame for frame as on the wire, and never slows time', () => {
    const doc = new FakeDoc();
    const hud = new PvpHud({ document: doc as unknown as Document, parent: doc.body as unknown as HTMLElement });
    const hudRoot = hud.root as unknown as FakeEl;
    const layoutOf = (id: string): PvpMapLayout | null => (id === 'test_arena' ? ARENA : null);
    const marksman = clonePvpLoadout(PVP_PRESETS[2]);
    let host!: PvpP2pHost;
    const A = seat((bridge, onMessage) => {
      const made = PvpSession.quickHost(
        { mapId: 'test_arena', layout: ARENA, mode: 'tdm', warmupSec: 0, scoreLimit: 20, random: mulberry32(3), name: 'Test Host' }, { name: 'ALPHA' },
        { scene: new THREE.Scene(), hud, loadout: marksman, preset: 2, bridge, onMessage, layoutOf, start: false, pingIntervalMs: 0, random: mulberry32(8) },
      );
      host = made.host;
      return made.session;
    }, 'harrow');
    const B = seat((bridge, onMessage) => new PvpSession({
      link: host.connectLocal({ name: 'BRAVO' }, { pingIntervalMs: 0 }), scene: new THREE.Scene(), hud: null, bridge, onMessage, layoutOf,
    }), 'smg');
    const a = A.session, b = B.session;
    const frames = (n: number): void => {
      for (let i = 0; i < n; i++) {
        a.update(DT, A.state, new THREE.Vector3(...A.state.pos));
        b.update(DT, B.state, new THREE.Vector3(...B.state.pos));
        host.tick();
      }
    };
    expect(a.isTimeScaleLocked()).toBe(true);
    expect(a.ready).toBe(false);

    // ---- connect: HELLO, WELCOME, the state of the match, the loadout ----
    a.connect();
    b.connect();
    expect(a.ready && b.ready).toBe(true);
    expect([a.slot, b.slot]).toEqual([0, 1]);
    expect([a.team, b.team]).toEqual([1, 2]);
    expect(a.link.welcome!.info).toMatchObject({ name: 'Test Host', mapId: 'test_arena', mode: 'tdm', maxPlayers: 8, tickRate: 30 });
    expect(A.calls.map).toEqual([['test_arena', 'tdm', 'test_arena']]);
    expect(a.layout).toBe(ARENA);
    expect(a.match).toMatchObject({ phase: 'live', mode: 'tdm', scoreLimit: 20 });
    // The kit went up before the first spawn, through the same validation the host runs.
    expect(host.authority.view(a.slot)!.loadout).toEqual(validateLoadout(marksman).loadout);
    expect(host.authority.view(a.slot)!.loadout.rifle).toBe('harrow');
    expect(host.authority.view(b.slot)!.loadout.rifle).toBe('smg');

    // ---- the first life ----
    frames(12);
    expect(a.alive && b.alive).toBe(true);
    expect(A.calls.loadout).toEqual([['Marksman', 'harrow']]);
    expect(A.calls.respawn).toEqual([[[0, 0, 0], 0, 'Marksman']]);
    expect(B.calls.respawn[0][0]).toEqual([0, 0, -10]);
    expect(a.hp).toBe(PVP_PLAYER_MAX_HP);
    expect(a.rows.map(r => r.name)).toEqual(['ALPHA', 'BRAVO']);
    expect(hudRoot.all('pvp-hud-score-k').map(e => e.textContent)).toEqual(['SYNDICATE', 'DIRECTORATE']);
    expect(hudRoot.one('pvp-hud-chip-k').textContent).toBe('BRAIN CHIP [T]');
    expect(hudRoot.one('pvp-hud-chip').one('pvp-hud-streak-n').textContent).toBe('THERMAL');
    expect(a.stats.inputs).toBeGreaterThan(8);
    // The other player is on this screen, where the host has them, in the Directorate's two materials.
    const other = a.players!.get(b.slot)!;
    expect(other.visible).toBe(true);
    expect(other.position.toArray()).toEqual([0, 0, -10]);
    expect(other.name).toBe('BRAVO');
    expect(other.materials).toBe(a.players!.materialsOf(2));

    // ---- a pad: stand on it, the host hands the weapon over, the game is given it ----
    A.state.pos = [5, 0, 0];
    frames(4);
    expect(A.calls.grant).toEqual([['awl', 10]]);
    expect(a.carried.has('awl')).toBe(true);
    expect(a.pickups!.pads[0].state).toBe('respawning');
    expect(b.pickups!.pads[0].state).toBe('respawning');
    A.state.pos = [0, 0, 0];

    // ---- fire: the guess is shown before the host's answer, and the host agrees ----
    frames(66);
    const eye: [number, number, number] = [0, 1.62, 0];
    const aim = new THREE.Vector3(0, 1.2 - 1.62, -10).normalize();
    const dir: [number, number, number] = [aim.x, aim.y, aim.z];
    const guess = a.fire({ weaponId: 'harrow', origin: eye, dir })!;
    expect(guess).toMatchObject({ slot: b.slot, zone: 'torso' });
    expect(guess.dist).toBeCloseTo(10, 0);
    expect(A.log.slice(0, 2)).toEqual(['impact blood', 'confirm torso']);
    expect(a.stats).toMatchObject({ shots: 1, predictedHits: 1, confirmedHits: 1, mispredictions: 0 });
    // One hit, one puff of blood: the answer did not draw it a second time.
    expect(A.calls.impact).toHaveLength(1);
    expect(hudRoot.one('pvp-hud-hit').classList.contains('body')).toBe(true);
    expect(B.calls.damage).toHaveLength(1);
    expect(B.calls.damage[0][2]).toBe(a.slot);
    expect(B.calls.damage[0][3]).toBe('harrow');
    expect(b.hp).toBeLessThan(PVP_PLAYER_MAX_HP);
    frames(2);
    expect(a.players!.get(b.slot)!.hp).toBe(b.hp);

    // ---- kill: the feed, the gore where they stood, the death cam ----
    for (let i = 0; i < 20 && b.alive; i++) { frames(6); a.fire({ weaponId: 'harrow', origin: eye, dir }); }
    expect(b.alive).toBe(false);
    expect(a.match).toMatchObject({ scoreA: 1, scoreB: 0 });
    expect(hudRoot.one('pvp-hud-hit').classList.contains('kill')).toBe(true);
    const line = hudRoot.one('pvp-hud-feed').one('pvp-hud-kill');
    expect(line.all('pvp-hud-kill-who').map(w => w.textContent)).toEqual(['ALPHA', 'BRAVO']);
    expect(line.one('pvp-hud-kill-weapon').textContent).toBe('HARROW');
    expect(line.classList.contains('me')).toBe(true);
    expect(A.calls.gore).toHaveLength(1);
    expect(A.calls.gore[0][0]).toBe(b.slot);
    expect(A.calls.gore[0][1]).toEqual([0, 0, -10]);
    expect((A.calls.gore[0][2] as number[])[2]).toBeLessThan(-3);
    expect(a.players!.get(b.slot)!.visible).toBe(false);
    expect(a.fire({ weaponId: 'harrow', origin: eye, dir })).toBeNull();
    expect(B.calls.killed).toEqual([[a.slot, 'harrow']]);
    expect(b.deathCam).toMatchObject({ killer: a.slot, source: 'harrow', brainChip: 'thermal', killerHp: 150 });
    expect(b.deathCam!.mods).toEqual(marksman.rifleMods);
    expect(b.deathCam!.respawnMs).toBeGreaterThan(2000);
    expect(b.fire({ weaponId: 'smg', origin: [0, 1.62, -10], dir: [0, 0, 1] })).toBeNull();
    frames(2);
    expect(a.rows.find(r => r.slot === a.slot)).toMatchObject({ kills: 1, streak: 1 });

    // ---- respawn: three seconds, the same spot, the same kit ----
    frames(60);
    expect(b.alive).toBe(false);
    frames(40);
    expect(b.alive).toBe(true);
    expect(b.deathCam).toBeNull();
    expect(B.calls.respawn).toHaveLength(2);
    expect(B.calls.loadout).toHaveLength(2);
    expect(b.hp).toBe(PVP_PLAYER_MAX_HP);
    expect(a.players!.get(b.slot)!.visible).toBe(true);

    // ---- a streak: earned, called, seen by both sides, and it kills ----
    expect(a.callStreak(1, [0, 0, -10])).toBe(false);
    host.authority.grantStreak(a.slot, 'airstrike');
    expect(a.streaksReady.has('airstrike')).toBe(true);
    expect(a.streakSlots()[1]).toMatchObject({ id: 'airstrike', ready: true, key: '6', progress: 1 });
    A.state.pos = [0, 0, 40];
    frames(2);
    expect(a.callStreak(1, [0, 0, -10], 0)).toBe(true);
    expect(a.streaksReady.has('airstrike')).toBe(false);
    expect([...a.streaks!.active.values()].map(s => [s.streak, s.hostile])).toEqual([['airstrike', false]]);
    expect([...b.streaks!.active.values()].map(s => [s.streak, s.hostile])).toEqual([['airstrike', true]]);
    frames(200);
    expect(B.calls.killed.at(-1)).toEqual([a.slot, 'airstrike']);
    expect(A.calls.impact.filter(c => c[0] === 'explosion')).toHaveLength(8);
    expect(a.match).toMatchObject({ scoreA: 2 });
    expect(a.streaks!.active.size).toBe(0);

    // ---- nothing slowed time, and anything that tries is undone ----
    expect(a.slowmoCorrections).toBe(0);
    expect(A.clock.scale).toBe(1);
    A.clock.scale = 0.3;
    A.clock.slowmo = 0.3;
    frames(1);
    expect(A.clock).toMatchObject({ scale: 1, slowmo: 1 });
    expect(a.slowmoCorrections).toBe(1);
    expect(a.isTimeScaleLocked()).toBe(true);
    expect(b.isTimeScaleLocked()).toBe(true);
    expect(a.streaks!.timeScale).toBe(1);
    expect(PVP_ZERO_SLOWMO).toBe(true);
    expect(Object.values(PVP_DISABLED_FEATURES).every(Boolean)).toBe(true);
    expect(hudRoot.textContent.toUpperCase()).not.toContain('FOCUS');

    // ---- the frames really were frames ----
    expect(host.stats.badFrames).toBe(0);
    expect(host.stats.received).toBeGreaterThan(300);
    const link = a.link as PvpP2pClient;
    expect(link.stats.badFrames).toBe(0);
    expect(link.stats.bytesIn).toBeGreaterThan(10_000);
    link.ping();
    expect(link.rttMs).toBeGreaterThanOrEqual(0);

    // ---- leaving ----
    b.dispose();
    expect(host.authority.players.size).toBe(1);
    frames(2);
    expect(a.rows.map(r => r.name)).toEqual(['ALPHA']);
    a.dispose();
    expect(doc.body.children).toHaveLength(0);
    host.close();
  });

  it('the server puts the local player somewhere: the game is told, once', () => {
    let host!: PvpP2pHost;
    const A = seat((bridge, onMessage) => {
      const made = PvpSession.quickHost({ mapId: 'test_arena', layout: ARENA, mode: 'ffa', warmupSec: 0 }, { name: 'ALPHA' }, { hud: null, bridge, onMessage, start: false, pingIntervalMs: 0, layoutOf: () => ARENA });
      host = made.host;
      return made.session;
    }, 'smg');
    const a = A.session;
    a.connect();
    const frames = (n: number): void => { for (let i = 0; i < n; i++) { a.update(DT, A.state); host.tick(); } };
    frames(14);
    expect(a.alive).toBe(true);
    // No scene: nothing is drawn, and the match still runs.
    expect(a.players).toBeNull();
    expect(a.fire({ weaponId: 'smg', origin: [0, 1.6, 0], dir: [0, 0, -1] })).toBeNull();
    A.state.pos = [3, 0, 3];
    frames(4);
    expect(host.authority.view(a.slot)!.pos).toEqual([3, 0, 3]);
    host.authority.place(a.slot, [-14, 0, -5]);
    frames(14);
    expect(A.calls.teleport).toEqual([[[-14, 0, -5]]]);
    frames(20);
    expect(A.calls.teleport).toHaveLength(1);
    expect(host.authority.view(a.slot)!.placed).toBe(false);
    // [L]: the loadout form, and a kit chosen in it is the next life's.
    a.requestLoadoutOverlay();
    expect(A.calls.overlay).toHaveLength(1);
    expect(a.setLoadout({ ...clonePvpLoadout(PVP_PRESETS[4]), brainChip: 'focus' as never })).toEqual(['The Focus brain chip slows time, and nothing slows time in PVP. The Sonar brain chip was fitted instead.']);
    expect(a.loadout.brainChip).toBe('sonar');
    expect(host.authority.view(a.slot)!.nextLoadout!.rifle).toBe('flail');
    a.dispose();
    host.close();
  });

  it('a wrong password, a full host and a closed host are each said plainly', () => {
    const host = new PvpP2pHost({ mapId: 'test_arena', layout: ARENA, mode: 'tdm', warmupSec: 0, password: 'docket', maxPlayers: 2 });
    const [raw, theirs] = createMemoryPipePair();
    host.accept(raw);
    const wrong = new PvpP2pClient(theirs, { hello: { name: 'NOPE', password: 'guess' }, pingIntervalMs: 0 });
    wrong.connect();
    expect(wrong.ready).toBe(false);
    expect(wrong.lastError).toMatchObject({ code: 'bad_password' });
    expect(wrong.send({ op: 13, channel: 'all', text: 'hello' })).toBe(false);
    const one = host.connectLocal({ name: 'ONE' }, { pingIntervalMs: 0 });
    const two = host.connectLocal({ name: 'TWO' }, { pingIntervalMs: 0 });
    const three = host.connectLocal({ name: 'THREE' }, { pingIntervalMs: 0 });
    for (const c of [one, two, three]) c.connect();
    expect([one.slot, two.slot, three.slot]).toEqual([0, 1, -1]);
    expect(three.lastError).toMatchObject({ code: 'server_full' });
    const heard: string[] = [];
    two.onMessage(msg => { if (msg.op === 77) heard.push(`${msg.from}:${msg.text}`); });
    expect(one.send({ op: 13, channel: 'all', text: '  first  ' })).toBe(true);
    expect(heard).toEqual(['0:first']);
    host.close();
    expect(one.state).toBe('closed');
    expect(one.lastError).toMatchObject({ code: 'shutdown' });
    expect(one.send({ op: 13, channel: 'all', text: 'anyone' })).toBe(false);
  });

  it('runs over the co-op transport: guests find the host in a room, and only the host answers', () => {
    const hub = new Hub();
    const host = new PvpP2pHost({ mapId: 'test_arena', layout: ARENA, mode: 'ffa', warmupSec: 0 });
    host.attachRoom(hub.open('pvp-QUICK', 'pw', 'host-peer'));
    const g1 = PvpP2pClient.overRoom(hub.open('pvp-QUICK', 'pw', 'guest-1'), { hello: { name: 'KESTREL' }, pingIntervalMs: 0 });
    const g2 = PvpP2pClient.overRoom(hub.open('pvp-QUICK', 'pw', 'guest-2'), { hello: { name: 'MARROW' }, pingIntervalMs: 0 });
    const seen: number[] = [];
    g1.onMessage(msg => seen.push(msg.op));
    hub.flush();
    g1.connect();
    g2.connect();
    hub.flush();
    expect(g1.ready && g2.ready).toBe(true);
    expect([g1.slot, g2.slot].sort()).toEqual([0, 1]);
    expect(host.authority.scoreboard().map(r => r.name).sort()).toEqual(['KESTREL', 'MARROW']);
    // One guest's own frames reach the other guest too, and are not taken for the host's.
    expect(g1.stats.badFrames + g2.stats.badFrames).toBe(0);
    for (let i = 0; i < 12; i++) { host.tick(); hub.flush(); }
    expect(seen.filter(op => op === S2C_SNAPSHOT)).toHaveLength(12);
    const snap = seen.lastIndexOf(S2C_SNAPSHOT);
    expect(snap).toBeGreaterThan(0);
    expect(host.authority.view(g1.slot)!.alive).toBe(true);
    // A guest leaves: its seat is free again.
    g2.close();
    hub.flush();
    expect(host.authority.players.size).toBe(1);
    host.close();
  });
});

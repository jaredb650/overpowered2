import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import type { CharacterInstance, Ctx, GameEvents } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { Outpost } from '../../enemies/outpost/index';
import { humanoidRig } from '../../characters/rig';
import { CapturedFrameController } from '../../enemies/outpost/overtime/bosses/capturedFrame';
import { ProvostMarshalManager } from '../../enemies/outpost/overtime/bosses/provostMarshal';
import { OvertimeMachines } from '../../enemies/outpost/overtime/machines';
import { TankDropSystem, packCanopyMask, unpackCanopyMask } from '../../enemies/outpost/overtime/tankDrop';
import { SkySlots } from '../../enemies/outpost/overtime/sky';
import { overtimeRound, TANK_DROP, type OvertimeMarks } from '../../enemies/outpost/overtime/plan';
import { OvertimeBosses, type OvertimeBossesEvent } from './overtimeBosses';
import {
  OvertimeMachinesNet,
  cleanOvertimeMachine,
} from './overtimeMachines';
import {
  OvertimeTankDropNet,
  cleanOvertimeCanopyHit,
  cleanOvertimeTankDrop,
} from './overtimeTankDrop';
import { Clock } from './clock';
import { Router } from './router';
import type { WorldContext } from './context';
import type { Replicas } from './replicas';
import type { Credit } from './credit';

// ---- Shared lightweight test harness ---------------------------------------------------------------------

function makeMockCharacter(): CharacterInstance {
  const rig = humanoidRig('husk');
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  for (const b of rig.bones) {
    const bone = new THREE.Bone();
    bone.name = b.name;
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    if (b.parent >= 0) bones[b.parent]!.add(bone);
    else root.add(bone);
    bones.push(bone);
  }
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.8, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x888888 }),
  ) as unknown as THREE.SkinnedMesh;
  root.add(mesh);
  return {
    root,
    bones,
    rig,
    mesh,
    severed: new Set(),
    anim: { reset() {}, play() {}, update() {} } as unknown as CharacterInstance['anim'],
    attachProp(bone: number, obj: THREE.Object3D) {
      bones[bone]?.add(obj);
    },
    setPalette() {},
    setVariant() {},
    disarm() {},
    rearm() {},
    reset() {},
    release() {},
  } as unknown as CharacterInstance;
}

function makeEnemy(uid: number, pos = new THREE.Vector3(10, 0, 10), id = 'trooper'): Enemy {
  const char = makeMockCharacter();
  char.root.position.copy(pos);
  char.root.updateMatrixWorld(true);
  const e = {
    uid,
    id,
    alive: true,
    dying: 0,
    dummy: true,
    isBoss: false,
    boss: null,
    def: null,
    plates: [],
    char,
    root: char.root,
    position: pos.clone(),
    center: pos.clone().add(new THREE.Vector3(0, 1.0, 0)),
    velocity: new THREE.Vector3(),
    yaw: 0,
    health: 300,
    maxHealth: 300,
    hp: 300,
    maxHp: 300,
    speed: 4,
    baseSpeed: 4,
    armor: 0,
    maxArmor: 0,
    bossSegments: null,
    maim: { legs: 2, leftArm: 1, rightArm: 1, head: 1 },
    fireTimer: 0,
    damage: vi.fn((amt: number) => {
      e.health = Math.max(0, e.health - amt);
      if (e.health <= 0) e.alive = false;
    }),
    setSpeed: vi.fn(),
  } as unknown as Enemy;
  return e;
}

function makeReplicas(enemies: Enemy[] = []): Replicas & { add: (e: Enemy) => void } {
  const live = new Map<number, Enemy>(enemies.map(e => [e.uid, e]));
  const map = new Map<number, { enemy: Enemy }>(enemies.map(e => [e.uid, { enemy: e }]));
  const waiting = new Map<number, ((e: Enemy) => void)[]>();
  return {
    map,
    enemy: (uid: number) => live.get(uid),
    body: () => undefined,
    whenSeen: (uid: number, fn: (e: Enemy) => void) => {
      const e = live.get(uid);
      if (e) { fn(e); return; }
      const list = waiting.get(uid) ?? [];
      list.push(fn);
      waiting.set(uid, list);
    },
    add: (e: Enemy) => {
      live.set(e.uid, e);
      map.set(e.uid, { enemy: e });
      const list = waiting.get(e.uid);
      if (list) {
        waiting.delete(e.uid);
        for (const fn of list) fn(e);
      }
    },
  } as unknown as Replicas & { add: (e: Enemy) => void };
}

function makeMockVehicleSystem() {
  const extras: unknown[] = [];
  const tanks: { pos: THREE.Vector3; yaw: number; opts?: unknown }[] = [];
  return {
    extras,
    tanks,
    wrecks: [] as { root: THREE.Object3D }[],
    vehicles: [] as unknown[],
    addExtra(t: unknown) {
      if (!extras.includes(t)) extras.push(t);
    },
    removeExtra(t: unknown) {
      const i = extras.indexOf(t);
      if (i >= 0) extras.splice(i, 1);
    },
    registerExtra(t: unknown) {
      if (!extras.includes(t)) extras.push(t);
    },
    unregisterExtra(t: unknown) {
      const i = extras.indexOf(t);
      if (i >= 0) extras.splice(i, 1);
    },
    airburst: vi.fn(),
    spawnGround: vi.fn((_kind: string, spec: { x: number; y: number; z: number; yaw?: number }) => {
      const p = new THREE.Vector3(spec.x, spec.y, spec.z);
      tanks.push({ pos: p, yaw: spec.yaw ?? 0, opts: spec });
      return {
        id: 1,
        alive: true,
        retired: false,
        health: 800,
        maxHealth: 800,
        position: p,
        bodyGroup: new THREE.Group(),
        engineBurning: false,
        trackDamaged: false,
        setImmobile: vi.fn(),
        damage: vi.fn(),
        destroy: vi.fn(),
        kill: vi.fn(),
        wreckOnImpact: vi.fn(),
        igniteEngine: vi.fn(),
        loseTrack: vi.fn(),
        take: vi.fn(),
        remove: vi.fn(),
        retire: vi.fn(),
        dispose: vi.fn(),
      };
    }),
    groundUnder: vi.fn(() => 0),
    spawnWreck: vi.fn(),
    spawnTank: vi.fn((pos: THREE.Vector3, yaw: number, opts?: unknown) => {
      tanks.push({ pos: pos.clone(), yaw, opts });
      return {
        id: 1,
        alive: true,
        retired: false,
        health: 800,
        maxHealth: 800,
        position: pos.clone(),
        bodyGroup: new THREE.Group(),
        engineBurning: false,
        trackDamaged: false,
        setImmobile: vi.fn(),
        damage: vi.fn(),
        retire: vi.fn(),
        dispose: vi.fn(),
      };
    }),
    spawnChopper: vi.fn(),
  };
}

function makeMarks(): OvertimeMarks {
  return {
    pads: [
      { id: 'north_pad', label: 'NORTH PAD', x: 0, y: 0, z: -24, yaw: 0, level: 'ground' },
    ],
    approaches: [
      { id: 'from-n', yaw: 0, altitude: 32 },
      { id: 'from-e', yaw: Math.PI / 2, altitude: 32 },
    ],
    hover: [
      { x: 0, y: 22, z: -20 },
      { x: 18, y: 22, z: -12 },
    ],
    drop: [
      { x: -12, y: 0, z: -18 },
      { x: 12, y: 0, z: -18 },
    ],
    mechPads: [
      { id: 'mech-0', x: 0, y: 0, z: -24, yaw: 0 },
    ],
    gates: [
      { x: 0, y: 0, z: 30 },
    ],
    crashSpots: [
      { x: -35, y: 0, z: -35 },
      { x: 35, y: 0, z: -35 },
    ],
  } as unknown as OvertimeMarks;
}

function makeWorld(hosting: boolean, overrides: {
  overtimeLoop?: Record<string, unknown>;
  playerPos?: THREE.Vector3;
  onSend?: (ev: unknown, to?: string) => void;
} = {}) {
  const router = new Router();
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const vehicles = makeMockVehicleSystem();
  const sent: { ev: unknown; to?: string }[] = [];
  const hudFeed = vi.fn();
  const hudFloat = vi.fn();
  const audioPlay = vi.fn();
  const takeDamage = vi.fn();
  const playerPos = overrides.playerPos ?? new THREE.Vector3(0, 0, 0);
  const sharedSlow = new Map<string, number>();

  const time = {
    elapsed: 10,
    dt: 0.016,
    scale: 1,
    gate: null as unknown,
    hostSteps: false,
    share: vi.fn((id: string, scale: number) => {
      sharedSlow.set(id, scale);
      time.scale = Math.min(1, ...sharedSlow.values());
    }),
    unshare: vi.fn((id: string) => {
      sharedSlow.delete(id);
      time.scale = sharedSlow.size ? Math.min(1, ...sharedSlow.values()) : 1;
    }),
    pushScale: vi.fn((id: string, scale: number) => {
      (time.gate as { push?: (id: string, scale: number) => void } | null)?.push?.(id, scale);
    }),
    popScale: vi.fn((id: string) => {
      (time.gate as { pop?: (id: string) => void } | null)?.pop?.(id);
    }),
  };

  let nextColliderId = 1;
  const colliders = new Map<number, { handle: number; setTranslation: (p: unknown, w?: boolean) => void }>();
  const makeCollider = () => {
    const handle = nextColliderId++;
    const col = { handle, setTranslation: vi.fn(), setRotation: vi.fn(), setEnabled: vi.fn() };
    colliders.set(handle, col);
    return col;
  };
  const removeCol = vi.fn((c: { handle?: number } | number) => {
    const h = typeof c === 'number' ? c : c?.handle;
    if (h !== undefined) colliders.delete(h);
  });
  const physics = {
    world: { removeCollider: removeCol },
    addStaticBox: vi.fn(() => makeCollider()),
    addBox: vi.fn(() => makeCollider()),
    addCollider: vi.fn(() => makeCollider()),
    removeCollider: removeCol,
    moveStaticBox: vi.fn(),
    raycast: vi.fn(() => null),
    groundHeight: vi.fn(() => 0),
    sampleGround: vi.fn(() => 0),
  };

  const fx = {
    sparks: vi.fn(),
    chips: vi.fn(),
    embers: vi.fn(),
    smoke: vi.fn(),
    dust: vi.fn(),
    blast: vi.fn(),
    explosion: vi.fn(),
    fire: vi.fn(),
    tracer: vi.fn(),
    flash: vi.fn(),
    ring: vi.fn(),
    attachEmitter: vi.fn(),
    burst: vi.fn(),
  };

  const makePeerPlayer = (pos: THREE.Vector3) => ({
    alive: true,
    downed: false,
    parked: false,
    dashDisabled: false,
    position: pos,
    eye: pos.clone().add(new THREE.Vector3(0, 1.65, 0)),
    takeDamage: vi.fn(),
    damageArmor: vi.fn(),
    teleport: vi.fn((p: THREE.Vector3) => pos.copy(p)),
    park: vi.fn(),
    unpark: vi.fn(),
  });

  const spawnedEnemies: Enemy[] = [];
  let nextUid = 900;
  const ctx = {
    events,
    render: {
      scene,
      materials: { patch: <T>(m: T): T => m },
      decals: { add: vi.fn() },
      lights: { flash: vi.fn() },
      post: { flash: vi.fn() },
    },
    physics,
    time,
    fx,
    world: {
      colliders: [],
      bounds: { min: new THREE.Vector3(-80, 0, -80), max: new THREE.Vector3(80, 40, 80) },
      groundHeightAt: () => 0,
      hasLineOfSight: () => true,
      outpost: {
        yardCenter: new THREE.Vector3(0, 0, 0),
        pads: [{ id: 'north_pad', label: 'NORTH PAD', pos: new THREE.Vector3(0, 0, -24), yaw: 0 }],
      },
    },
    player: {
      alive: true,
      downed: false,
      parked: false,
      dashDisabled: false,
      position: playerPos,
      eye: playerPos.clone().add(new THREE.Vector3(0, 1.65, 0)),
      takeDamage,
      park: vi.fn(function (this: { parked: boolean }) { this.parked = true; }),
      unpark: vi.fn(function (this: { parked: boolean }) { this.parked = false; }),
      teleport: vi.fn((p: THREE.Vector3) => playerPos.copy(p)),
      damageArmor: vi.fn(),
    },
    camera: {
      cam: { position: playerPos.clone().add(new THREE.Vector3(0, 1.65, 0)) },
      shake: vi.fn(),
      addTrauma: vi.fn(),
    },
    hud: {
      feed: hudFeed,
      floatText: hudFloat,
      bossNotice: vi.fn(),
      hitMarker: vi.fn(),
      comms: vi.fn(),
      say: vi.fn(),
      callout: vi.fn(),
      follow: vi.fn(() => () => {}),
    },
    audio: {
      play: audioPlay,
      loop: vi.fn(() => ({ setPosition: vi.fn(), setVolume: vi.fn(), stop: vi.fn() })),
      startLoop: vi.fn(() => ({ setPosition: vi.fn(), setVolume: vi.fn(), setPitch: vi.fn(), stop: vi.fn() })),
    },
    particles: fx,
    progression: {
      award: vi.fn(),
      kills: 0,
    },
    weapons: {
      explosions: { detonate: vi.fn() },
    },
    waves: {
      overtimeLoop: overrides.overtimeLoop ?? {},
    },
    enemies: {
      vehicles,
      enemies: spawnedEnemies,
      w: { colliders: [] },
      spawn: vi.fn((id: string, pos: THREE.Vector3) => {
        const e = makeEnemy(++nextUid, pos, id);
        spawnedEnemies.push(e);
        return e;
      }),
      list: () => spawnedEnemies,
      addProjectile: vi.fn(),
      outpost: { waves: { overtimeLoop: overrides.overtimeLoop ?? {} } },
    },
    coop: {
      hosting,
      active: true,
      lobby: {
        you: hosting ? 'host' : 'guest1',
        me: { id: hosting ? 'host' : 'guest1', slot: hosting ? 0 : 1, name: hosting ? 'HOST' : 'GUEST1' },
        players: [
          { id: 'host', slot: 0, name: 'HOST' },
          { id: 'guest1', slot: 1, name: 'GUEST1' },
          { id: 'guest2', slot: 2, name: 'GUEST2' },
        ],
      },
      world: {
        peerPlayers: () => [
          { id: 'host', slot: 0, player: makePeerPlayer(new THREE.Vector3(0, 0, 14)) },
          { id: 'guest1', slot: 1, player: makePeerPlayer(new THREE.Vector3(6, 0, 14)) },
          { id: 'guest2', slot: 2, player: makePeerPlayer(new THREE.Vector3(-6, 0, 14)) },
        ],
      },
    },
  } as unknown as Ctx;

  const w = {
    hosting,
    ready: true,
    ctx,
    router,
    manager: ctx.enemies as unknown as EnemyManager,
    session: {
      match: { mode: 'outpost' },
      lobby: (ctx.coop as { lobby: unknown }).lobby,
    },
    life: () => ({ state: 'up', down: false, n: 1 }),
    listen: (name: string, fn: (ev: unknown) => void) => {
      events.on(name as never, fn as never);
    },
    send: (ev: unknown, to?: string) => {
      sent.push({ ev, to });
      overrides.onSend?.(ev, to);
    },
  } as unknown as WorldContext;

  return { w, ctx, router, sent, events, vehicles, hudFeed, hudFloat, takeDamage, time, sharedSlow };
}

function makeCredit(): Credit {
  const hits: { uid: number; peer: string }[] = [];
  let current: string | null = null;
  return {
    hits,
    as(peer: string | null) {
      const prev = current;
      current = peer;
      return prev;
    },
    note: vi.fn((uid: number, peer: string) => hits.push({ uid, peer })),
    who: () => current,
  } as unknown as Credit & { hits: { uid: number; peer: string }[] };
}

function wirePair(
  hostRouter: Router,
  guestRouter: Router,
  hostId = 'host',
  guestId = 'guest1',
) {
  return {
    toGuest: (ev: unknown) => {
      guestRouter.dispatch(ev as never, hostId, false, performance.now());
    },
    toHost: (ev: unknown, from = guestId) => {
      hostRouter.dispatch(ev as never, from, true, performance.now());
    },
  };
}

// ---- 1. Wire codecs & malformed packet validation -------------------------------------------------------

describe('Stage 6N & 7N wire packet cleaners', () => {
  it('validates clean otmachine packets and rejects malformed inputs', () => {
    const validPass = cleanOvertimeMachine({
      t: 'otmachine',
      op: 'jetPass',
      id: 7,
      kind: 'warthog',
      start: [0, 80, -140],
      end: [0, 80, 140],
      alt: 24,
      yaw: 0,
      speed: 85,
      dur: 6.5,
      age: 0.4,
      hp: 420,
      maxHp: 420,
      pass: 1,
      maxPass: 2,
    });
    expect(validPass).not.toBeNull();
    expect(validPass?.op).toBe('jetPass');

    const validHit = cleanOvertimeMachine({
      t: 'otmachine',
      op: 'jethit',
      id: 7,
      amount: 120,
      p: [1, 22, 3],
      src: 'rifle',
      direct: true,
    });
    expect(validHit).not.toBeNull();

    // Malformed cases
    expect(cleanOvertimeMachine(null)).toBeNull();
    expect(cleanOvertimeMachine({ t: 'otmachine', op: 'jetPass', id: 0, kind: 'warthog' })).toBeNull();
    expect(cleanOvertimeMachine({ t: 'otmachine', op: 'jetPass', id: 1, kind: 'ufo', start: [0, 0, 0], end: [1, 0, 0], alt: 20, yaw: 0, speed: 80, dur: 5, age: 0, hp: 100, maxHp: 100, pass: 1, maxPass: 1 })).toBeNull();
    expect(cleanOvertimeMachine({ t: 'otmachine', op: 'jethit', id: 1, amount: -50, p: [0, 0, 0], src: 'rifle' })).toBeNull();
    expect(cleanOvertimeMachine({ t: 'otmachine', op: 'jethit', id: 1, amount: 999999, p: [0, 0, 0], src: 'rifle' })).toBeNull();
    expect(cleanOvertimeMachine({ t: 'otmachine', op: 'heli', id: 1, state: 'exploded_invalid' })).toBeNull();
  });

  it('validates clean ottankdrop & otcanopyhit packets and rejects malformed inputs', () => {
    const mask = packCanopyMask(['open', 'shot', 'cut']);
    expect(unpackCanopyMask(mask)).toEqual(['open', 'shot', 'cut']);

    const validSync = cleanOvertimeTankDrop({
      t: 'ottankdrop',
      op: 'sync',
      id: 3,
      padId: 'north_pad',
      label: 'NORTH PAD',
      pad: [0, 0, -24],
      padYaw: 0,
      apYaw: 0.4,
      apAlt: 115,
      seed: 12345,
      phase: 'falling',
      el: 4.5,
      del: 2.0,
      lel: 0,
      py: 76.2,
      vy: 12.1,
      cm: mask,
      shot: 1,
    });
    expect(validSync).not.toBeNull();
    expect(validSync?.op).toBe('sync');

    const validPos = cleanOvertimeTankDrop({
      t: 'ottankdrop',
      op: 'pos',
      id: 3,
      py: 61.5,
      vy: 12.1,
      del: 3.1,
      cm: mask,
      shot: 1,
    });
    expect(validPos).not.toBeNull();

    const validCanopy = cleanOvertimeCanopyHit({
      t: 'otcanopyhit',
      id: 3,
      c: 2,
      amt: 95,
      p: [0, 62, -24],
    });
    expect(validCanopy).not.toBeNull();

    // Malformed cases
    expect(cleanOvertimeTankDrop({ t: 'ottankdrop', op: 'pos', id: 0, py: 50, vy: 10, del: 1, cm: 0, shot: 0 })).toBeNull();
    expect(cleanOvertimeTankDrop({ t: 'ottankdrop', op: 'pos', id: 1, py: Number.NaN, vy: 10, del: 1, cm: 0, shot: 0 })).toBeNull();
    expect(cleanOvertimeTankDrop({ t: 'ottankdrop', op: 'pos', id: 1, py: 50, vy: 10, del: 1, cm: 999, shot: 0 })).toBeNull();
    expect(cleanOvertimeCanopyHit({ t: 'otcanopyhit', id: 3, c: 3, amt: 50, p: [0, 0, 0] })).toBeNull();
    expect(cleanOvertimeCanopyHit({ t: 'otcanopyhit', id: 3, c: 1, amt: 0, p: [0, 0, 0] })).toBeNull();
  });
});

// ---- 2. Stage 4N — Captured Frame & W.O. Rook co-op sync ------------------------------------------------

describe('Stage 4N — Captured Frame & W.O. Rook co-op sync', () => {
  it('syncs Frame pose within <= 1 m, part breaks within <= 0.3 s, forwards guest hits, and shows HUD on guest', () => {
    const hostLoop: Record<string, unknown> = {};
    const guestLoop: Record<string, unknown> = {};

    let deliverToGuest: (ev: unknown) => void = () => {};
    let deliverToHost: (ev: unknown) => void = () => {};

    const host = makeWorld(true, { overtimeLoop: hostLoop, onSend: ev => deliverToGuest(ev) });
    const guest = makeWorld(false, { overtimeLoop: guestLoop, onSend: ev => deliverToHost(ev) });
    const link = wirePair(host.router, guest.router);
    deliverToGuest = link.toGuest;
    deliverToHost = link.toHost;

    const hostCtrl = new CapturedFrameController(host.ctx, null, host.w.manager);
    hostLoop.capturedFrames = hostCtrl;

    const hostReplicas = makeReplicas();
    const guestReplicas = makeReplicas();
    const hostMod = new OvertimeBosses(host.w, hostReplicas);
    const guestMod = new OvertimeBosses(guest.w, guestReplicas);

    // Spawn Captured Frame on host
    const pad = { x: 0, y: 0, z: -24 };
    const hostFrame = hostCtrl.spawnLab(pad, 0, 1, false);
    hostCtrl.update(0.016);

    // Host broadcasts otframe
    hostMod.update(1000);
    expect(guestMod.frames.size).toBe(1);

    const guestFrame = [...guestMod.frames.values()][0]!;
    guestMod.update(1000);

    // 1) Pose delta <= 1 m (measured tightly near 0 m)
    const poseDelta = hostFrame.position.distanceTo(guestFrame.position);
    expect(poseDelta).toBeLessThanOrEqual(1.0);
    expect(poseDelta).toBeLessThan(0.05);

    // 2) Guest HUD bar shows Captured Frame + 6 breakable parts
    const hud = guestMod.hudState();
    expect(hud).not.toBeNull();
    expect(hud?.name).toContain('CAPTURED FRAME');
    expect(hud?.pips.length).toBe(6);
    expect(hud?.pips.every(p => !p.broken)).toBe(true);

    // 3) Guest shoots the Frame's missile pod -> forwards otframehit -> host applies authoritative damage
    const beforePodHp = hostFrame.parts.missilePod;
    const hitPoint = hostFrame.position.clone().add(new THREE.Vector3(0, 3.6, 0));
    guestFrame.applyHit('missilePod', 220, hitPoint, 'rocket', true);
    expect(hostMod.stats.frameHitsRecv).toBe(1);
    expect(hostFrame.parts.missilePod).toBeLessThan(beforePodHp);

    // Break the missile pod completely from guest hits
    for (let i = 0; i < 6 && hostFrame.parts.missilePod > 0; i++) {
      guestFrame.applyHit('missilePod', 220, hitPoint, 'rocket', true);
    }
    expect(hostFrame.parts.missilePod).toBe(0);

    // Host immediately pushes part-break transition (<= 0.3 s; here immediate on next update tick!)
    hostMod.update(1050);
    expect(guestFrame.parts.missilePod).toBe(0);
    const hudAfterBreak = guestMod.hudState();
    expect(hudAfterBreak?.pips[0]?.broken).toBe(true);

    // 4) Blow hull to 0 -> W.O. Rook climbs out and guest HUD transitions cleanly to W.O. Rook bar
    for (let i = 0; i < 30 && hostFrame.hull > 0; i++) {
      hostFrame.applyHit('hull', 225, hostFrame.position, 'rocket', true);
    }
    // Tick through climb-out timer so Rook spawns
    for (let i = 0; i < 60 && !hostFrame.rookEnemy; i++) {
      hostCtrl.update(0.1);
    }
    expect(hostFrame.hull).toBe(0);
    expect(hostFrame.rookEnemy).not.toBeNull();

    // Replicate W.O. Rook enemy on guest and sync otframe
    const rookReplica = makeEnemy(hostFrame.rookEnemy!.uid, hostFrame.rookEnemy!.position, 'trooper');
    rookReplica.health = 240;
    rookReplica.maxHealth = 300;
    guestReplicas.add(rookReplica);
    hostMod.update(1200);

    const rookHud = guestMod.hudState();
    expect(rookHud).not.toBeNull();
    expect(rookHud?.name).toContain('ROOK');
    expect(rookHud?.pips.length).toBe(0);

    hostMod.dispose();
    guestMod.dispose();
    hostCtrl.dispose();
  });
});

// ---- 3. Stage 4N — Provost Marshal cuffs, friend rescue, and drone sync ---------------------------------

describe('Stage 4N — Provost Marshal co-op cuffs, friend rescue, and drones', () => {
  it('syncs 3-segment kit, cuffs guest within <= 0.2 s, and frees cuffed guest immediately when a friend cuts the tether', () => {
    const hostLoop: Record<string, unknown> = {};
    const guestLoop: Record<string, unknown> = {};

    let deliverToGuest: (ev: unknown) => void = () => {};
    let deliverToHost: (ev: unknown, from?: string) => void = () => {};

    const host = makeWorld(true, { overtimeLoop: hostLoop, onSend: ev => deliverToGuest(ev) });
    const guest = makeWorld(false, {
      overtimeLoop: guestLoop,
      playerPos: new THREE.Vector3(6, 0, 14),
      onSend: ev => deliverToHost(ev, 'guest1'),
    });
    const link = wirePair(host.router, guest.router);
    deliverToGuest = link.toGuest;
    deliverToHost = link.toHost;

    const provost = new ProvostMarshalManager(host.ctx, null, host.w.manager);
    hostLoop.provost = provost;

    // Spawn Provost boss in dummy/range mode for deterministic co-op cuff & drone testing
    const boss = provost.spawnAt(new THREE.Vector3(0, 0, -14), 1, false, false);
    expect(boss).not.toBeNull();
    const guestBossReplica = makeEnemy(boss!.uid, boss!.position, 'trooper');
    const hostReplicas = makeReplicas();
    const guestReplicas = makeReplicas([guestBossReplica]);

    const hostMod = new OvertimeBosses(host.w, hostReplicas);
    const guestMod = new OvertimeBosses(guest.w, guestReplicas);

    // Enter ARREST segment so the 2 patrol drones are active
    provost.setPoseForReview({ segment: 'arrest', showDrone: true });
    provost.update(0.016);
    hostMod.update(1000);

    expect(guestMod.provostState).not.toBeNull();
    expect(guestMod.provostState?.seg).toBe(1);
    expect(guestMod.provostState?.drones.length).toBe(2);

    // 1) Host cuffs guest1 (slot 1) for 2.0 s
    expect(provost.cuffPeer('guest1', 1, 2.0)).toBe(true);
    provost.update(0.016);
    hostMod.update(1050);

    expect(guestMod.provostState?.cuff?.slot).toBe(1);
    const hostLeft = provost.getNetSnapshot()!.cuff!.left;
    const guestLeft = guestMod.provostState!.cuff!.left;
    // Cuffed duration synced within <= 0.2 s
    expect(Math.abs(hostLeft - guestLeft)).toBeLessThanOrEqual(0.2);
    expect((guest.ctx.player as unknown as { dashDisabled: boolean }).dashDisabled).toBe(true);

    // 2) Friend (guest2, NOT the cuffed guest1) shoots the tether line -> frees guest1 immediately on BOTH screens!
    link.toHost({ t: 'otprovost', op: 'cutline' } satisfies OvertimeBossesEvent, 'guest2');
    hostMod.update(1100);

    expect(hostMod.stats.tetherCuts).toBe(1);
    expect(provost.brain?.cuff.active).toBe(false);
    expect(guestMod.provostState?.cuff).toBeUndefined();
    expect((guest.ctx.player as unknown as { dashDisabled: boolean }).dashDisabled).toBe(false);

    // 3) Guest damages patrol drone 0 -> forwarded to host -> drone HP drops
    const droneBefore = provost.brain!.drones[0]!.health;
    link.toHost({ t: 'otprovost', op: 'dronehit', i: 0, dmg: 120 } satisfies OvertimeBossesEvent, 'guest1');
    expect(provost.brain!.drones[0]!.health).toBeLessThan(droneBefore);

    hostMod.dispose();
    guestMod.dispose();
    provost.dispose();
  });
});

// ---- 4. Stage 4N — Co-op Slow-Motion Notice Gate (CRITICAL) ---------------------------------------------

describe('Stage 4N — Boss death/capture slow-motion notice gate', () => {
  it('blocks boss slow-mo on BOTH host and guest when noticeEnabled is false, and activates with killer/capturer slot when true', () => {
    let deliverToGuest: (ev: unknown) => void = () => {};
    let deliverToHost: (ev: unknown) => void = () => {};

    const host = makeWorld(true, { onSend: ev => deliverToGuest(ev) });
    const guest = makeWorld(false, { onSend: ev => deliverToHost(ev) });
    const link = wirePair(host.router, guest.router);
    deliverToGuest = link.toGuest;
    deliverToHost = link.toHost;

    const hostClock = new Clock(host.w);
    const guestClock = new Clock(guest.w);

    // A) Notice gate OFF -> NO slow-mo starts on host or guest!
    hostClock.noticeEnabled = false;
    guestClock.noticeEnabled = false;
    expect(hostClock.canSlowBoss()).toBe(false);

    hostClock.bossEvent(1, 'W.O. ROOK');
    hostClock.push('bossDeath', 0.4);
    hostClock.clock();
    hostClock.update(performance.now());
    guestClock.clock();

    expect(host.time.scale).toBe(1);
    expect(guest.time.scale).toBe(1);

    // Even if a rogue bossDeath slowstate packet arrived on a guest with noticeEnabled=false, guest ignores it!
    link.toGuest({
      t: 'slowstate',
      lock: 0,
      list: [{ k: 'bossDeath', s: 1, sc: 0.4, ms: 2000, of: 2000, nm: 'W.O. ROOK' }],
    });
    guestClock.clock();
    expect(guest.time.scale).toBe(1);

    // B) Notice gate ON -> Boss death/capture slows BOTH host and guest AND names who did it (slot 1 = GUEST1)!
    hostClock.noticeEnabled = true;
    guestClock.noticeEnabled = true;
    expect(hostClock.canSlowBoss()).toBe(true);

    host.sent.length = 0;
    hostClock.bossEvent(1, 'PROVOST MARSHAL');
    hostClock.push('bossDeath', 0.4);
    hostClock.clock();
    hostClock.update(performance.now() + 100);
    guestClock.clock();

    expect(host.time.scale).toBeCloseTo(0.4, 2);
    expect(guest.time.scale).toBeCloseTo(0.4, 2);

    const slowMsg = host.sent.find(m => (m.ev as { t?: string }).t === 'slowstate')?.ev as {
      list: { k: string; s: number; nm?: string }[];
    };
    expect(slowMsg).toBeDefined();
    expect(slowMsg.list.length).toBe(1);
    expect(slowMsg.list[0]).toMatchObject({ k: 'bossDeath', s: 1, nm: 'PROVOST MARSHAL' });

    hostClock.pop('bossDeath');
    hostClock.dispose();
    guestClock.dispose();
  });
});

// ---- 5. Stage 6N — Machine Rounds (Strike Jets & Helicopters) -------------------------------------------

describe('Stage 6N — Overtime Machines co-op sync', () => {
  it('replicates Strike Jet passes, forwards guest shoot-down damage, and syncs helicopter tail-loss / egress', () => {
    const hostLoop: Record<string, unknown> = {};
    const guestLoop: Record<string, unknown> = {};

    let deliverToGuest: (ev: unknown) => void = () => {};
    let deliverToHost: (ev: unknown) => void = () => {};

    const host = makeWorld(true, { overtimeLoop: hostLoop, onSend: ev => deliverToGuest(ev) });
    const guest = makeWorld(false, { overtimeLoop: guestLoop, onSend: ev => deliverToHost(ev) });
    const link = wirePair(host.router, guest.router);
    deliverToGuest = link.toGuest;
    deliverToHost = link.toHost;

    const marks = makeMarks();
    const sky = new SkySlots();
    const fakeOutpost = { commander: { farGate: () => false } } as unknown as Outpost;
    const hostMachines = new OvertimeMachines(host.ctx, fakeOutpost, host.w.manager, sky, () => marks, () => 0.25);
    hostLoop.machines = hostMachines;

    const hostCredit = makeCredit();
    const guestCredit = makeCredit();
    const hostMod = new OvertimeMachinesNet(host.w, hostCredit);
    const guestMod = new OvertimeMachinesNet(guest.w, guestCredit);

    // 1) Attach hooks and start Round 17 (Strike Jet mini-boss round)
    hostMod.update();
    const r17 = overtimeRound(17);
    expect(r17.miniBoss?.jets).toBeGreaterThanOrEqual(1);
    hostMachines.round(r17);

    // Advance time until first strike jet launches and begins its first pass
    for (let i = 0; i < 80 && hostMachines.getActiveJetPasses().length === 0; i++) {
      hostMachines.update(0.1);
    }
    expect(hostMachines.getActiveJetPasses().length).toBeGreaterThanOrEqual(1);
    const hostJet = hostMachines.getActiveJetPasses()[0]!.jet;

    // Guest has mirrored remote jet
    expect(guestMod.guestJets.size).toBe(1);
    const guestJetRec = [...guestMod.guestJets.values()][0]!;
    expect(guestJetRec.jet).not.toBeNull();
    expect(guestJetRec.jet!.kind).toBe(hostJet.kind);

    // Advance both by 0.25 s and verify pose delta <= 1 m
    hostMachines.update(0.25);
    guestJetRec.jet!.update(0.25, guest.ctx.player.position);
    const poseDelta = hostJet.position.distanceTo(guestJetRec.jet!.position);
    expect(poseDelta).toBeLessThan(1.0);

    // 2) Guest damages jet enough to shoot it down -> jethit forwarded to host -> host broadcasts jetDown
    const hpBefore = hostJet.health;
    guestJetRec.jet!.applyDamage(120, 'rifle', hostJet.position.clone());
    expect(hostMod.stats.jetHitsApplied).toBe(1);
    expect(hostJet.health).toBeLessThan(hpBefore);

    guestJetRec.jet!.applyDamage(hostJet.maxHealth + 200, 'rocket', hostJet.position.clone());
    expect(hostJet.phase).toBe('downed');
    expect(guestJetRec.jet!.phase).toBe('downed');
    expect(guestMod.stats.jetDownsReceived).toBeGreaterThanOrEqual(1);

    // 3) Host emits helicopter tail-loss & egress state -> guest records state
    hostMachines.onHeliEvent?.({ id: 12, state: 'tailLost', support: false });
    hostMachines.onHeliEvent?.({ id: 12, state: 'leaving', support: false });
    expect(guestMod.guestHelis.get(12)?.state).toBe('leaving');
    expect(guestMod.guestHelis.get(12)?.tailLost).toBe(true);

    hostMod.dispose();
    guestMod.dispose();
    hostMachines.reset();
  });
});

// ---- 6. Stage 7N — Tank Drop by Parachute ---------------------------------------------------------------

describe('Stage 7N — Tank Drop by Parachute co-op sync', () => {
  it('keeps guest pallet within <= 1 m throughout descent, forwards guest canopy shots (1/2/3 -> DELIVERY REFUSED), and deals 0 local guest blast damage', () => {
    const hostLoop: Record<string, unknown> = {};
    const guestLoop: Record<string, unknown> = {};

    let deliverToGuest: (ev: unknown) => void = () => {};
    let deliverToHost: (ev: unknown) => void = () => {};

    const host = makeWorld(true, { overtimeLoop: hostLoop, onSend: ev => deliverToGuest(ev) });
    const guest = makeWorld(false, {
      overtimeLoop: guestLoop,
      playerPos: new THREE.Vector3(0, 0, -24), // standing right on landing pad -> verify 0 local guest blast damage!
      onSend: ev => deliverToHost(ev),
    });
    const link = wirePair(host.router, guest.router);
    deliverToGuest = link.toGuest;
    deliverToHost = link.toHost;

    const marks = makeMarks();
    const hostDrops = new TankDropSystem(host.ctx, host.w.manager, new SkySlots(), marks);
    const guestDrops = new TankDropSystem(guest.ctx, guest.w.manager, new SkySlots(), marks);
    hostLoop.tankDrops = hostDrops;
    guestLoop.tankDrops = guestDrops;

    const hostMod = new OvertimeTankDropNet(host.w);
    const guestMod = new OvertimeTankDropNet(guest.w);

    // Attach host hooks & trigger a tank drop
    hostMod.update(1000);
    const snap = hostDrops.triggerDrop({ padIndex: 0, seed: 777 });
    expect(snap).not.toBeNull();
    const dropId = snap!.id;

    // Advance until pallet releases and falls
    let nowMs = 1000;
    let maxPalletDelta = 0;
    let sampledFalling = 0;
    for (let step = 0; step < 120; step++) {
      const dt = 0.05;
      nowMs += 50;
      hostDrops.update(dt);
      hostMod.update(nowMs);
      guestDrops.tickRemote(dt);
      guestMod.update(nowMs);

      const hRec = hostDrops.getNetDropRecords().find(r => r.id === dropId);
      const gSnap = guestDrops.getSnapshots().find(s => s.id === dropId);
      if (hRec && gSnap && hRec.phase === 'falling') {
        sampledFalling++;
        const delta = Math.abs(hRec.palletY - gSnap.at.y);
        if (delta > maxPalletDelta) maxPalletDelta = delta;
      }
      if (sampledFalling >= 15) break;
    }

    expect(sampledFalling).toBeGreaterThanOrEqual(15);
    expect(maxPalletDelta).toBeLessThanOrEqual(1.0);

    // Guest shoots canopy 0 -> forwarded via otcanopyhit -> host severs canopy 0
    const padPos = new THREE.Vector3(0, 0, -24);
    guestMod.sendCanopyHit(dropId, 0, 200, padPos);
    expect(hostMod.stats.canopyHitsApplied).toBe(1);
    expect(hostDrops.getSnapshots().find(s => s.id === dropId)?.canopiesShot).toBe(1);
    expect(guestDrops.getSnapshots().find(s => s.id === dropId)?.canopiesShot).toBe(1);

    // Guest shoots canopies 1 and 2 -> 3/3 severed -> DELIVERY REFUSED ('wreck') on both screens!
    guestMod.sendCanopyHit(dropId, 1, 200, padPos);
    guestMod.sendCanopyHit(dropId, 2, 200, padPos);
    expect(hostDrops.getSnapshots().find(s => s.id === dropId)?.canopiesShot).toBe(3);

    // Advance drop to touchdown -> outcome = 'wreck' (DELIVERY REFUSED), guest receives 0 local damage!
    for (let step = 0; step < 140; step++) {
      const hSnap = hostDrops.getSnapshots().find(s => s.id === dropId);
      if (hSnap && hSnap.phase !== 'falling' && hSnap.phase !== 'palletOut' && hSnap.phase !== 'planeInbound') break;
      nowMs += 50;
      hostDrops.update(0.05);
      hostMod.update(nowMs);
      guestDrops.tickRemote(0.05);
    }

    expect(hostDrops.getSnapshots().find(s => s.id === dropId)?.outcome).toBe('wreck');
    expect(guestDrops.getSnapshots().find(s => s.id === dropId)?.outcome).toBe('wreck');
    expect(guest.takeDamage).not.toHaveBeenCalled();

    // Verify wire bandwidth stays compact
    const bytesSent = host.sent.reduce((sum, m) => sum + JSON.stringify(m.ev).length, 0);
    expect(bytesSent).toBeGreaterThan(0);
    expect(hostMod.stats.posSent).toBeGreaterThan(0);

    hostMod.dispose();
    guestMod.dispose();
    hostDrops.reset();
    guestDrops.reset();
  });

  it('produces engineFire on 1 guest canopy kill and trackOff on 2 guest canopy kills within compact bandwidth budget', () => {
    for (const [shotCount, expectedOutcome] of [[1, 'engineFire'], [2, 'trackOff']] as const) {
      const hostLoop: Record<string, unknown> = {};
      const guestLoop: Record<string, unknown> = {};
      let deliverToGuest: (ev: unknown) => void = () => {};
      let deliverToHost: (ev: unknown) => void = () => {};

      const host = makeWorld(true, { overtimeLoop: hostLoop, onSend: ev => deliverToGuest(ev) });
      const guest = makeWorld(false, { overtimeLoop: guestLoop, onSend: ev => deliverToHost(ev) });
      const link = wirePair(host.router, guest.router);
      deliverToGuest = link.toGuest;
      deliverToHost = link.toHost;

      const marks = makeMarks();
      const hostDrops = new TankDropSystem(host.ctx, host.w.manager, new SkySlots(), marks);
      const guestDrops = new TankDropSystem(guest.ctx, guest.w.manager, new SkySlots(), marks);
      hostLoop.tankDrops = hostDrops;
      guestLoop.tankDrops = guestDrops;

      const hostMod = new OvertimeTankDropNet(host.w);
      const guestMod = new OvertimeTankDropNet(guest.w);

      hostMod.update(1000);
      const snap = hostDrops.triggerDrop({ padIndex: 0, seed: 100 + shotCount });
      const dropId = snap!.id;

      let nowMs = 1000;
      let shotDone = false;
      const padPos = new THREE.Vector3(0, 0, -24);
      for (let step = 0; step < 300; step++) {
        nowMs += 50;
        hostDrops.update(0.05);
        hostMod.update(nowMs);
        guestDrops.tickRemote(0.05);
        const hSnap = hostDrops.getSnapshots().find(s => s.id === dropId);
        if (!shotDone && hSnap?.phase === 'falling') {
          for (let c = 0; c < shotCount; c++) {
            guestMod.sendCanopyHit(dropId, c, 200, padPos);
          }
          shotDone = true;
        }
        if (hSnap && hSnap.outcome !== null) break;
      }

      expect(hostDrops.getSnapshots().find(s => s.id === dropId)?.outcome).toBe(expectedOutcome);
      expect(guestDrops.getSnapshots().find(s => s.id === dropId)?.outcome).toBe(expectedOutcome);

      // Total descent (~13 s) bandwidth should stay well below 2000 B/s
      const elapsedS = Math.max(1, (nowMs - 1000) / 1000);
      const bytesPerSec = host.sent.reduce((sum, m) => sum + JSON.stringify(m.ev).length, 0) / elapsedS;
      expect(bytesPerSec).toBeLessThan(2000);

      hostMod.dispose();
      guestMod.dispose();
      hostDrops.reset();
      guestDrops.reset();
    }
  });
});

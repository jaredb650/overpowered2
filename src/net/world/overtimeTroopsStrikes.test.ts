import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import type { CharacterInstance, Ctx, GameEvents } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { humanoidRig } from '../../characters/rig';
import {
  STRIKE_KINDS, STRIKES, type Item9Part, type LimbState, type StrikeKind, type StrikeOrder,
} from '../../enemies/outpost/overtime/plan';
import { SkySlots } from '../../enemies/outpost/overtime/sky';
import {
  generateStrikeImpacts, OvertimeStrikes,
} from '../../enemies/outpost/overtime/strikes';
import {
  cleanOvertimeGun, cleanOvertimeTroop, OT_TROOP_KINDS, OvertimeTroops,
  packItem9State, unpackItem9State,
  type OvertimeTroopsEvent,
} from './overtimeTroops';
import {
  cleanOvertimeStrike, OvertimeStrikesNet, type OvertimeStrikesEvent,
} from './overtimeStrikes';
import { Chatter, type ChatterEvent } from './chatter';
import { Router } from './router';
import type { WorldContext } from './context';
import type { Replicas } from './replicas';
import type { Targeting } from './targeting';
import type { Emplacement, Emplacements } from '../../vehicles/emplacement';

// ---- Test helpers ----------------------------------------------------------------------------------------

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

function makeEnemy(uid: number, pos = new THREE.Vector3(10, 0, 10)): Enemy {
  const char = makeMockCharacter();
  char.root.position.copy(pos);
  char.root.updateMatrixWorld(true);
  const center = pos.clone().add(new THREE.Vector3(0, 1.0, 0));
  return {
    uid,
    id: 'trooper',
    alive: true,
    char,
    root: char.root,
    position: pos.clone(),
    center,
    velocity: new THREE.Vector3(),
    yaw: 0,
    hp: 100,
    maxHp: 100,
    tankBlown: false,
    maim: { legs: 2, leftArm: 1, rightArm: 1, head: 1 },
    fireTimer: 0,
    setSpeed: vi.fn(),
  } as unknown as Enemy;
}

function makeReplicas(enemies: Enemy[], bodies: Enemy[] = []): Replicas & { spawnLater: (e: Enemy) => void; killToCorpse: (uid: number) => void } {
  const live = new Map<number, Enemy>(enemies.map(e => [e.uid, e]));
  const dead = new Map<number, Enemy>(bodies.map(e => [e.uid, e]));
  const waiting = new Map<number, ((e: Enemy) => void)[]>();
  return {
    enemy: (uid: number) => live.get(uid),
    body: (uid: number) => dead.get(uid),
    whenSeen: (uid: number, fn: (e: Enemy) => void) => {
      const e = live.get(uid);
      if (e) { fn(e); return; }
      const list = waiting.get(uid) ?? [];
      list.push(fn);
      waiting.set(uid, list);
    },
    spawnLater: (e: Enemy) => {
      live.set(e.uid, e);
      const list = waiting.get(e.uid);
      if (list) {
        waiting.delete(e.uid);
        for (const fn of list) fn(e);
      }
    },
    killToCorpse: (uid: number) => {
      const e = live.get(uid);
      if (e) {
        e.alive = false;
        live.delete(uid);
        dead.set(uid, e);
      }
    },
  } as unknown as Replicas & { spawnLater: (e: Enemy) => void; killToCorpse: (uid: number) => void };
}

function makeFakeEmplacement(pos: THREE.Vector3, yaw: number, arc: number, pitchMax: number): Emplacement {
  const gun = {
    spec: { pos: pos.clone(), yaw, arc, level: 1, pitchMax },
    pivot: pos.clone().add(new THREE.Vector3(0, 1.15, 0)),
    standAt: pos.clone().add(new THREE.Vector3(0, 0, 1)),
    occupant: null as 'player' | object | null,
    hostile: false,
    remote: false,
    destroyed: false,
    aimYaw: yaw,
    aimPitch: 0,
    shooting: false,
    occupy(who: 'player' | object, hostile: boolean) {
      if (gun.occupant !== null) return false;
      gun.occupant = who;
      gun.hostile = hostile;
      return true;
    },
    vacate(who: object) {
      if (gun.occupant === who) {
        gun.occupant = null;
        gun.hostile = false;
        gun.remote = false;
        gun.shooting = false;
      }
    },
    aimAt(target: THREE.Vector3) {
      const dx = target.x - gun.pivot.x;
      const dy = target.y - gun.pivot.y;
      const dz = target.z - gun.pivot.z;
      gun.aimYaw = Math.atan2(-dx, -dz);
      gun.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    trigger(on: boolean) {
      gun.shooting = on;
    },
    destroy() {
      gun.destroyed = true;
      gun.occupant = null;
    },
    dispose: vi.fn(),
  };
  return gun as unknown as Emplacement;
}

function makeFakeEmplacements(): Emplacements & { list: Emplacement[] } {
  const list: Emplacement[] = [];
  return {
    list,
    place(spec: { pos: THREE.Vector3; yaw: number; arc: number; pitchMax?: number }) {
      const g = makeFakeEmplacement(spec.pos, spec.yaw, spec.arc, spec.pitchMax ?? 0.45);
      list.push(g);
      return g;
    },
    remove(g: Emplacement) {
      const i = list.indexOf(g);
      if (i >= 0) list.splice(i, 1);
    },
  } as unknown as Emplacements & { list: Emplacement[] };
}

function makeWorld(hosting: boolean, overrides: {
  events?: EventBus<GameEvents>;
  scene?: THREE.Scene;
  elapsed?: number;
  enemies?: unknown;
  emplacements?: Emplacements;
  playerPos?: THREE.Vector3;
  camPos?: THREE.Vector3;
  onSend?: (ev: unknown, to?: string) => void;
} = {}): { w: WorldContext; router: Router; sent: { ev: unknown; to?: string }[]; events: EventBus<GameEvents>; hudFeed: ReturnType<typeof vi.fn>; hudFloat: ReturnType<typeof vi.fn>; audioPlay: ReturnType<typeof vi.fn> } {
  const router = new Router();
  const events = overrides.events ?? new EventBus<GameEvents>();
  const scene = overrides.scene ?? new THREE.Scene();
  const sent: { ev: unknown; to?: string }[] = [];
  const hudFeed = vi.fn();
  const hudFloat = vi.fn();
  const audioPlay = vi.fn();
  const playerPos = overrides.playerPos ?? new THREE.Vector3(0, 0, 0);
  const camPos = overrides.camPos ?? playerPos.clone().add(new THREE.Vector3(0, 1.65, 0));

  const ctx = {
    events,
    render: { scene, materials: { patch: <T>(m: T): T => m } },
    time: { elapsed: overrides.elapsed ?? 10, dt: 0.016 },
    player: {
      alive: true,
      position: playerPos,
      eye: playerPos.clone().add(new THREE.Vector3(0, 1.65, 0)),
      takeDamage: vi.fn(),
    },
    camera: { cam: { position: camPos } },
    hud: { feed: hudFeed, floatText: hudFloat },
    audio: { play: audioPlay },
    enemies: overrides.enemies ?? {},
    progression: overrides.emplacements ? { callInsManager: { emplacements: overrides.emplacements } } : {},
    coop: { hosting, active: true },
  } as unknown as Ctx;

  const w = {
    hosting,
    ctx,
    router,
    session: {
      match: { mode: 'outpost' },
      lobby: {
        you: hosting ? 'host' : 'guest1',
        me: { id: hosting ? 'host' : 'guest1', slot: hosting ? 0 : 1 },
        players: [
          { id: 'host', slot: 0 },
          { id: 'guest1', slot: 1 },
        ],
      },
    },
    team: { overtimeJoin: { round: 11, command: 'Whitcombe', retired: [] } },
    life: () => ({ down: false, n: 1 }),
    listen: (name: string, fn: (ev: unknown) => void) => {
      events.on(name as never, fn as never);
    },
    send: (ev: unknown, to?: string) => {
      sent.push({ ev, to });
      overrides.onSend?.(ev, to);
    },
  } as unknown as WorldContext;

  return { w, router, sent, events, hudFeed, hudFloat, audioPlay };
}

function makeStrikeCtx(opts: {
  isGuest: boolean;
  underRoof?: boolean;
  playerPos?: THREE.Vector3;
  guestPos?: THREE.Vector3;
}): {
  ctx: Ctx;
  hostTakeDamage: ReturnType<typeof vi.fn>;
  guestTakeDamage: ReturnType<typeof vi.fn>;
  strikes: OvertimeStrikes;
  events: EventBus<GameEvents>;
} {
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const hostTakeDamage = vi.fn();
  const guestTakeDamage = vi.fn();
  const hostPos = opts.playerPos ?? new THREE.Vector3(0, 0, 0);
  const guestPos = opts.guestPos ?? new THREE.Vector3(2, 0, 0);

  const hostPlayer = {
    alive: true,
    position: hostPos.clone(),
    eye: hostPos.clone().add(new THREE.Vector3(0, 1.65, 0)),
    takeDamage: hostTakeDamage,
  };
  const guestPlayer = {
    alive: true,
    position: guestPos.clone(),
    eye: guestPos.clone().add(new THREE.Vector3(0, 1.65, 0)),
    takeDamage: guestTakeDamage,
  };

  const physics = {
    raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
      // Sky-downward impact resolution hits ground y = 0 (or roof y = 4 when underRoof).
      if (dir.y < -0.5) {
        const y = opts.underRoof ? 4 : 0;
        const dist = origin.y - y;
        if (dist >= 0 && dist <= maxDist) {
          return { point: new THREE.Vector3(origin.x, y, origin.z), distance: dist };
        }
        return null;
      }
      // Overhead roof probe (upward raycast from player head).
      if (dir.y > 0.5) {
        return opts.underRoof
          ? { point: new THREE.Vector3(origin.x, origin.y + 2.5, origin.z), distance: 2.5 }
          : null;
      }
      return null;
    },
  };

  const ctx = {
    events,
    render: { scene, materials: { patch: <T>(m: T): T => m } },
    time: { elapsed: 100, dt: 0.05 },
    player: opts.isGuest ? guestPlayer : hostPlayer,
    physics,
    audio: { play: vi.fn() },
    fx: { tracer: vi.fn(), smoke: vi.fn(), explosion: vi.fn(), flash: vi.fn() },
    combat: { explode: vi.fn() },
    hud: { feed: vi.fn(), floatText: vi.fn() },
    shields: { list: [] },
    enemies: { query: () => 0, applyDamage: vi.fn(), registerHitTarget: vi.fn(), unregisterHitTarget: vi.fn() },
    coop: { hosting: !opts.isGuest, active: true },
  } as unknown as Ctx;

  const outpost = {
    soldiers: [],
    noise: vi.fn(),
    comms: null,
    crowd: {
      players: () => [
        { id: 'host', player: hostPlayer },
        { id: 'guest1', player: guestPlayer },
      ],
    },
  } as unknown as import('../../enemies/outpost/index').Outpost;

  const manager = {
    alive: [],
    registerHitTarget: vi.fn(),
    unregisterHitTarget: vi.fn(),
  } as unknown as import('../../enemies/EnemyManager').EnemyManager;

  const strikes = new OvertimeStrikes(ctx, outpost, manager, new SkySlots(), null);
  return { ctx, hostTakeDamage, guestTakeDamage, strikes, events };
}

// ---- Wire format tests -----------------------------------------------------------------------------------

describe('Stage 3N wire formats (ottroop + otgun)', () => {
  it('round-trips packItem9State / unpackItem9State across all 5 limbs and 3 visual flags', () => {
    const limbs: readonly [LimbState, LimbState, LimbState, LimbState, LimbState] = ['working', 'damaged', 'destroyed', 'damaged', 'working'];
    const packed = packItem9State(limbs, true, true, true);
    expect(packed).toBeGreaterThan(0);
    expect(packed).toBeLessThanOrEqual(0x1fff);
    expect(unpackItem9State(packed)).toEqual({
      limbs: ['working', 'damaged', 'destroyed', 'damaged', 'working'],
      coreOpen: true,
      shieldActive: true,
      charging: true,
    });

    const allDark = packItem9State(['destroyed', 'destroyed', 'destroyed', 'destroyed', 'destroyed'], false, false, false);
    expect(unpackItem9State(allDark)).toEqual({
      limbs: ['destroyed', 'destroyed', 'destroyed', 'destroyed', 'destroyed'],
      coreOpen: false,
      shieldActive: false,
      charging: false,
    });
  });

  it('round-trips all 7 troop kinds, gone, and disconnect over JSON', () => {
    const sync: OvertimeTroopsEvent = {
      t: 'ottroop',
      op: 'sync',
      full: true,
      rows: [
        [101, 0, 1],                                  // flame (tanks burst)
        [102, 1, 1],                                  // morale (megaphone raised)
        [103, 2, 1],                                  // optic (eye glow active)
        [104, 3, 1, 7],                               // linked (berserk, pair 7)
        [105, 4, 3],                                  // weapons (loader + carrying)
        [106, 5, packItem9State(['working', 'damaged', 'destroyed', 'working', 'damaged'], true, true, false) | (7 << 13)],
        [107, 6, 1, 12.5, 0.25, -8.75],               // air liaison (designator beam)
      ],
    };
    expect(cleanOvertimeTroop(JSON.parse(JSON.stringify(sync)))).toEqual(sync);

    const gone: OvertimeTroopsEvent = { t: 'ottroop', op: 'gone', uids: [101, 102] };
    expect(cleanOvertimeTroop(JSON.parse(JSON.stringify(gone)))).toEqual(gone);

    const disc: OvertimeTroopsEvent = { t: 'ottroop', op: 'disconnect', id: 4, clean: true, at: [5, 1.2, -3], bonus: 500 };
    expect(cleanOvertimeTroop(JSON.parse(JSON.stringify(disc)))).toEqual(disc);
  });

  it('rejects malformed ottroop and otgun packets', () => {
    expect(cleanOvertimeTroop(null)).toBeNull();
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'sync', rows: [[0, 0, 0]] })).toBeNull(); // uid 0
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'sync', rows: [[1, 7, 0]] })).toBeNull(); // bad kind
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'sync', rows: [[1, 0, 2]] })).toBeNull(); // flame state > 1
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'sync', rows: [[1, 6, 1, Infinity, 0, 0]] })).toBeNull();
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'gone', uids: [0] })).toBeNull();
    expect(cleanOvertimeTroop({ t: 'ottroop', op: 'disconnect', id: -1, clean: true })).toBeNull();

    const place = { t: 'otgun', op: 'place', id: 1, pos: [10, 0, -5], yaw: 1.5, arc: 1.1, pitchMax: 0.45 };
    expect(cleanOvertimeGun(JSON.parse(JSON.stringify(place)))).toEqual(place);
    const state = { t: 'otgun', op: 'state', id: 1, occ: 2, yaw: 0.5, pitch: -0.1, firing: true };
    expect(cleanOvertimeGun(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const seat = { t: 'otgun', op: 'seat', id: 1, on: true, yaw: 0.5, pitch: 0.1, firing: false };
    expect(cleanOvertimeGun(JSON.parse(JSON.stringify(seat)))).toEqual(seat);
    const rem = { t: 'otgun', op: 'remove', id: 1, destroyed: true };
    expect(cleanOvertimeGun(JSON.parse(JSON.stringify(rem)))).toEqual(rem);

    expect(cleanOvertimeGun({ ...place, id: 0 })).toBeNull();
    expect(cleanOvertimeGun({ ...place, pos: [NaN, 0, 0] })).toBeNull();
    expect(cleanOvertimeGun({ ...state, occ: 99 })).toBeNull();
    expect(cleanOvertimeGun({ ...seat, yaw: Infinity })).toBeNull();
  });
});

describe('Stage 5N wire formats (otstrike)', () => {
  it('round-trips order for all 4 strike kinds, cancel, and jethit over JSON', () => {
    for (const kind of STRIKE_KINDS) {
      const order: OvertimeStrikesEvent = {
        t: 'otstrike',
        op: 'order',
        id: 12,
        kind,
        at: [14.25, 0.5, -9.5],
        yaw: 1.234,
        seed: 0x12345678,
        warn: STRIKES[kind].warn,
        age: 0.125,
        accurate: true,
        alt: 28,
      };
      expect(cleanOvertimeStrike(JSON.parse(JSON.stringify(order)))).toEqual(order);
    }
    const cancel: OvertimeStrikesEvent = { t: 'otstrike', op: 'cancel', id: 12, jetDown: true };
    expect(cleanOvertimeStrike(JSON.parse(JSON.stringify(cancel)))).toEqual(cancel);
    const jethit: OvertimeStrikesEvent = { t: 'otstrike', op: 'jethit', id: 12, amount: 45, source: 'rifle' };
    expect(cleanOvertimeStrike(JSON.parse(JSON.stringify(jethit)))).toEqual(jethit);
  });

  it('rejects malformed otstrike packets', () => {
    expect(cleanOvertimeStrike(null)).toBeNull();
    expect(cleanOvertimeStrike({ t: 'otstrike', op: 'order', id: 0, kind: 'shelling', at: [0, 0, 0], yaw: 0, seed: 1, warn: 4, age: 0, accurate: true, alt: 28 })).toBeNull();
    expect(cleanOvertimeStrike({ t: 'otstrike', op: 'order', id: 1, kind: 'nuke', at: [0, 0, 0], yaw: 0, seed: 1, warn: 4, age: 0, accurate: true, alt: 28 })).toBeNull();
    expect(cleanOvertimeStrike({ t: 'otstrike', op: 'order', id: 1, kind: 'bombs', at: [Infinity, 0, 0], yaw: 0, seed: 1, warn: 4, age: 0, accurate: true, alt: 28 })).toBeNull();
    expect(cleanOvertimeStrike({ t: 'otstrike', op: 'jethit', id: 1, amount: -5, source: 'rifle' })).toBeNull();
    expect(cleanOvertimeStrike({ t: 'otstrike', op: 'jethit', id: 1, amount: 10, source: 'x'.repeat(40) })).toBeNull();
  });
});

// ---- Guest Troop Replication tests (all 7 troop kinds) ---------------------------------------------------

describe('Stage 3N guest troop replication (all 7 Overtime troops)', () => {
  it('dresses and updates all 7 troop kinds on guest, including deferred spawn, limb events, optic glow, beam, and clean disconnect', () => {
    const flame = makeEnemy(101, new THREE.Vector3(4, 0, 4));
    const morale = makeEnemy(102, new THREE.Vector3(6, 0, 4));
    const optic = makeEnemy(103, new THREE.Vector3(12, 0, 4)); // 12.6 m from guest camera (< 40 m)
    const linkedA = makeEnemy(104, new THREE.Vector3(8, 0, 8));
    const linkedB = makeEnemy(105, new THREE.Vector3(9, 0, 8));
    const gunner = makeEnemy(106, new THREE.Vector3(10, 0, 10));
    const loader = makeEnemy(107, new THREE.Vector3(11, 0, 10));
    const item9 = makeEnemy(108, new THREE.Vector3(14, 0, 6));
    const liaison = makeEnemy(109, new THREE.Vector3(16, 0, 6)); // will spawn AFTER sync arrives!

    const replicas = makeReplicas([flame, morale, optic, linkedA, linkedB, gunner, loader, item9]);
    const guest = makeWorld(false, {
      playerPos: new THREE.Vector3(0, 0, 0),
      camPos: new THREE.Vector3(0, 1.65, 0),
    });
    const limbEvents: { id: number; part: Item9Part; state: LimbState }[] = [];
    const discEvents: { id: number; clean: boolean }[] = [];
    guest.events.on('overtime:limb', ev => limbEvents.push(ev));
    guest.events.on('overtime:disconnect', ev => discEvents.push(ev));

    const mod = new OvertimeTroops(guest.w, replicas, {} as Targeting);
    const sendToGuest = (ev: OvertimeTroopsEvent) => guest.router.dispatch(ev as never, 'host', false, 0);

    // 1. Initial full sync for all 7 kinds (including Air Liaison before its replica spawns).
    const initialItem9Bits = packItem9State(['working', 'damaged', 'working', 'destroyed', 'working'], false, true, true);
    sendToGuest({
      t: 'ottroop',
      op: 'sync',
      full: true,
      rows: [
        [101, 0, 0],                                // Flame Trooper intact
        [102, 1, 1],                                // Morale Officer megaphone raised
        [103, 2, 1],                                // Optic eye glow ON
        [104, 3, 0, 1],                             // Linked Pair A (linked cyan)
        [105, 3, 0, 1],                             // Linked Pair B (linked cyan)
        [106, 4, 2],                                // Weapons Team gunner carrying
        [107, 4, 3],                                // Weapons Team loader carrying
        [108, 5, initialItem9Bits],                 // Item 9 with shield + charge + partial limb damage
        [109, 6, 1, 20, 0, 15],                     // Air Liaison designating (20, 0, 15)
      ],
    });

    // Verify all 8 live replicas dressed immediately and Air Liaison deferred until spawn.
    expect(mod.troops.size).toBe(9);
    expect(mod.troops.get(101)?.kind).toBe('flame');
    expect(mod.troops.get(101)?.dressed).toBe(true);
    expect(mod.troops.get(102)?.kind).toBe('morale');
    expect(mod.troops.get(103)?.eyeGlowVisible).toBe(true);
    expect(mod.troops.get(104)?.pairId).toBe(1);
    expect(mod.troops.get(105)?.pairId).toBe(1);
    expect(mod.troops.get(106)?.dressed).toBe(true);
    expect(mod.troops.get(107)?.dressed).toBe(true);
    expect(mod.troops.get(108)?.item9Limbs).toEqual(['working', 'damaged', 'working', 'destroyed', 'working']);
    expect(mod.troops.get(108)?.item9ShieldActive).toBe(true);
    expect(mod.troops.get(108)?.item9CoreOpen).toBe(false);
    expect(limbEvents).toEqual([
      { id: 108, part: 'rightArm', state: 'damaged' },
      { id: 108, part: 'head', state: 'destroyed' },
    ]);

    // Deferred spawn for Air Liaison replica -> dresses immediately & shows red designator beam!
    expect(mod.troops.get(109)?.dressed).toBe(false);
    replicas.spawnLater(liaison);
    expect(mod.troops.get(109)?.dressed).toBe(true);
    expect(mod.troops.get(109)?.beamVisible).toBe(true);
    expect(mod.troops.get(109)?.target).toEqual({ x: 20, y: 0, z: 15 });

    // 2. Delta updates: Flame Trooper tanks burst, Linked Pair goes berserk + Clean Disconnect,
    // Weapons Team deploys (carrying -> false), Item 9 legs destroyed (crawl) + back core shutters open,
    // Optic moves beyond 40 m -> eye glow hides!
    const crawlBits = packItem9State(['working', 'damaged', 'destroyed', 'destroyed', 'damaged'], true, false, false);
    sendToGuest({
      t: 'ottroop',
      op: 'sync',
      rows: [
        [101, 0, 1],        // Flame Trooper tanks burst
        [104, 3, 1, 1],     // Linked Pair A berserk
        [106, 4, 0],        // Gunner deployed (not carrying)
        [107, 4, 1],        // Loader deployed (not carrying)
        [108, 5, crawlBits], // Item 9 legs destroyed + core damaged + shutters open
        [109, 6, 0],        // Air Liaison stops designating
      ],
    });
    sendToGuest({ t: 'ottroop', op: 'disconnect', id: 1, clean: true, at: [8, 1, 8], bonus: 500 });

    // Check Flame Trooper tanks hidden on live mesh
    const tanks = flame.char.root.getObjectByName('flamer_back_tanks');
    expect(tanks?.visible).toBe(false);

    // Check Item 9 crawl state & back core shutters
    expect(item9.maim.legs).toBe(0);
    expect(item9.center.y).toBeCloseTo(item9.position.y + 0.45, 2);
    expect(mod.troops.get(108)?.item9CoreOpen).toBe(true);
    expect(mod.troops.get(108)?.item9ShieldActive).toBe(false);

    // Check Air Liaison beam hidden
    expect(mod.troops.get(109)?.beamVisible).toBe(false);

    // Check CLEAN DISCONNECT bonus fed to guest HUD + event + audio
    expect(discEvents).toEqual([{ id: 1, clean: true }]);
    expect(guest.hudFeed).toHaveBeenCalledWith('CLEAN DISCONNECT +500', expect.any(String));
    expect(guest.hudFloat).toHaveBeenCalled();
    expect(guest.audioPlay).toHaveBeenCalledWith('style_bonus');

    // Check Optic 40 m range gate on guest animate()
    optic.char.root.position.set(55, 0, 0);
    optic.position.set(55, 0, 0);
    optic.center.set(55, 1, 0);
    optic.char.root.updateMatrixWorld(true);
    mod.animate(0.016);
    expect(mod.troops.get(103)?.eyeGlowVisible).toBe(false);

    // Move Optic back to 25 m -> through-wall white eye glow visible again!
    optic.char.root.position.set(25, 0, 0);
    optic.position.set(25, 0, 0);
    optic.center.set(25, 1, 0);
    optic.char.root.updateMatrixWorld(true);
    mod.animate(0.016);
    expect(mod.troops.get(103)?.eyeGlowVisible).toBe(true);

    // Verify wire budget for a 9-troop full sync is tiny (well under 1500 B/s)
    const samplePacket = JSON.stringify({
      t: 'ottroop',
      op: 'sync',
      rows: [
        [101, 0, 0], [102, 1, 1], [103, 2, 1], [104, 3, 0, 1],
        [105, 3, 0, 1], [106, 4, 2], [107, 4, 3], [108, 5, initialItem9Bits], [109, 6, 1, 20, 0, 15],
      ],
    });
    expect(samplePacket.length).toBeLessThan(260);
    expect(OT_TROOP_KINDS).toHaveLength(7);

    mod.dispose();
  });

  it('hides Flame Trooper tanks on a kept corpse when tank-burst arrives after death', () => {
    const corpse = makeEnemy(201, new THREE.Vector3(5, 0, 5));
    const replicas = makeReplicas([corpse]);
    const guest = makeWorld(false);
    const mod = new OvertimeTroops(guest.w, replicas, {} as Targeting);

    // Dress while alive
    guest.router.dispatch({ t: 'ottroop', op: 'sync', rows: [[201, 0, 0]] } as never, 'host', false, 0);
    expect(corpse.char.root.getObjectByName('flamer_back_tanks')?.visible).toBe(true);

    // Move to kept corpse map (live enemy gone), then tank-burst row arrives
    replicas.killToCorpse(201);
    guest.router.dispatch({ t: 'ottroop', op: 'sync', rows: [[201, 0, 1]] } as never, 'host', false, 0);
    expect(corpse.char.root.getObjectByName('flamer_back_tanks')?.visible).toBe(false);
    mod.dispose();
  });

  it('replicates Weapons Team emplaced gun and lets guest man it with E while host grants seat & vacates on disconnect', () => {
    const hostGun = makeFakeEmplacement(new THREE.Vector3(12, 0, -4), 0.5, 1.1, 0.45);
    const hostEmplacements = makeFakeEmplacements();
    const guestEmplacements = makeFakeEmplacements();

    let guestRouter!: Router;
    let hostRouter!: Router;

    const host = makeWorld(true, {
      emplacements: hostEmplacements,
      enemies: {
        outpost: {
          weaponsTeam: {
            snapshotCrew: () => [],
            allDeployedGuns: [{ id: 1, gun: hostGun }],
          },
        },
      },
      onSend: ev => {
        if ((ev as { t?: string }).t === 'otgun') guestRouter.dispatch(ev as never, 'host', false, 0);
      },
    });
    const guest = makeWorld(false, {
      emplacements: guestEmplacements,
      playerPos: new THREE.Vector3(12, 0, -3),
      onSend: ev => {
        if ((ev as { t?: string }).t === 'otgun') hostRouter.dispatch(ev as never, 'guest1', true, 0);
      },
    });
    hostRouter = host.router;
    guestRouter = guest.router;

    const hostTargeting = {
      players: () => [
        { id: 'host', player: { position: new THREE.Vector3(0, 0, 0) } },
        { id: 'guest1', player: { position: new THREE.Vector3(12, 0, -3) } },
      ],
    } as unknown as Targeting;

    const hostMod = new OvertimeTroops(host.w, makeReplicas([]), hostTargeting);
    const guestMod = new OvertimeTroops(guest.w, makeReplicas([]), {} as Targeting);

    // 1. Host polls deployed gun -> guest receives `otgun: place` + `state`
    hostMod.update(100);
    expect(guestMod.guns.size).toBe(1);
    const replicatedGun = guestMod.guns.get(1)!;
    expect(replicatedGun.spec.pos.x).toBeCloseTo(12, 1);

    // 2. Guest presses `E` locally (mounts gun as `'player'`, aims, fires) -> sends `otgun: seat` to host
    const gunMock = replicatedGun as unknown as { occupant: 'player' | object | null; aimYaw: number; aimPitch: number; trigger: (on: boolean) => void };
    gunMock.occupant = 'player';
    gunMock.aimYaw = 0.8;
    gunMock.aimPitch = 0.1;
    gunMock.trigger(true);
    guestMod.update(200);

    // Host granted seat to guest sentinel, marked remote & non-hostile, and aimed/fired!
    expect(hostMod.stats.gunSeatsGranted).toBe(1);
    expect(hostGun.occupant).not.toBeNull();
    expect(hostGun.hostile).toBe(false);
    expect(hostGun.remote).toBe(true);
    expect(hostGun.shooting).toBe(true);

    // 3. Guest disconnects -> host `lostSeat('guest1')` vacates cleanly
    hostMod.lostSeat('guest1');
    expect(hostGun.occupant).toBeNull();
    expect(hostGun.shooting).toBe(false);

    hostMod.dispose();
    guestMod.dispose();
  });

  it('relays Overtime troop speech bubbles & custom radio lines (row: -1) to guests via Chatter', () => {
    const officerHost = makeEnemy(301, new THREE.Vector3(5, 0, 5));
    const officerGuest = makeEnemy(301, new THREE.Vector3(5, 0, 5));
    const receivedLines: { text: string; speaker: string | null; enemyUid: number | null; radio: boolean }[] = [];

    let guestRouter!: Router;
    const host = makeWorld(true, {
      onSend: ev => {
        const t = (ev as ChatterEvent).t;
        if (t === 'chatter' || t === 'chatcut') guestRouter.dispatch(ev as never, 'host', false, 0);
      },
    });
    const guest = makeWorld(false);
    guestRouter = guest.router;
    guest.events.on('comms:line', line => {
      receivedLines.push({
        text: line.text,
        speaker: line.speaker,
        enemyUid: line.enemy?.uid ?? null,
        radio: line.radio === true,
      });
    });

    new Chatter(host.w, makeReplicas([officerHost]));
    new Chatter(guest.w, makeReplicas([officerGuest]));

    // Morale Officer speech bubble (local enemy, row: -1, custom speaker)
    host.events.emit('comms:line', {
      kind: 'order',
      row: -1,
      name: -1,
      dead: -1,
      slots: null,
      why: 'morale_rally',
      voice: -1,
      clip: null,
      text: 'Hold your ground! Eyes front!',
      squad: 'Officer',
      speaker: 'Morale Officer',
      enemy: officerHost,
      position: officerHost.center.clone(),
      radio: false,
      ally: false,
    });

    // Air Liaison radio callout (radio: true, custom clip)
    host.events.emit('comms:line', {
      kind: 'order',
      row: -1,
      name: -1,
      dead: -1,
      slots: null,
      why: 'air_liaison',
      voice: -1,
      clip: 'ot.air.shelling',
      text: 'Battery six, fire for effect on my mark.',
      squad: 'Air Liaison',
      speaker: 'Air Liaison',
      enemy: null,
      position: new THREE.Vector3(0, 0, 0),
      radio: true,
      ally: false,
    });

    expect(receivedLines).toEqual([
      { text: 'Hold your ground! Eyes front!', speaker: 'Morale Officer', enemyUid: 301, radio: false },
      { text: 'Battery six, fire for effect on my mark.', speaker: 'Air Liaison', enemyUid: null, radio: true },
    ]);
  });
});

// ---- Stage 5N Strikes Co-op Replication tests (all 4 kinds) ----------------------------------------------

describe('Stage 5N Strikes Co-op Replication', () => {
  it.each<StrikeKind>(['shelling', 'strafe', 'rocket', 'bombs'])(
    'replicates %s from host to guest with exact seed determinism, < 0.2 s sync, and 0 guest self-damage',
    kind => {
      const hostEnv = makeStrikeCtx({ isGuest: false, underRoof: false, playerPos: new THREE.Vector3(0, 0, 0), guestPos: new THREE.Vector3(1.5, 0, 0) });
      const guestEnv = makeStrikeCtx({ isGuest: true, underRoof: false, guestPos: new THREE.Vector3(1.5, 0, 0) });

      let guestRouter!: Router;
      let hostRouter!: Router;

      const hostW = makeWorld(true, {
        events: hostEnv.events,
        elapsed: 100,
        enemies: { outpost: { waves: { overtimeLoop: { strikes: hostEnv.strikes } } } },
        onSend: ev => {
          if ((ev as { t?: string }).t === 'otstrike') guestRouter.dispatch(ev as never, 'host', false, 0);
        },
      });
      const guestW = makeWorld(false, {
        events: guestEnv.events,
        elapsed: 100,
        enemies: { outpost: { waves: { overtimeLoop: { strikes: guestEnv.strikes } } } },
        onSend: ev => {
          if ((ev as { t?: string }).t === 'otstrike') hostRouter.dispatch(ev as never, 'guest1', true, 0);
        },
      });
      hostRouter = hostW.router;
      guestRouter = guestW.router;

      const hostNet = new OvertimeStrikesNet(hostW.w);
      const guestNet = new OvertimeStrikesNet(guestW.w);

      const guestChipOrders: StrikeOrder[] = [];
      guestEnv.events.on('overtime:strike', o => guestChipOrders.push(o));

      const t0 = performance.now();
      const hostOrder = hostEnv.strikes.triggerStrike(kind, {
        at: new THREE.Vector3(1.5, 0, 0),
        yaw: 0.75,
        seed: 0x5eed1234,
        force: true, forceAccurate: true,
      })!;
      expect(hostOrder).not.toBeNull();

      // Sync latency < 0.2 s and exact position + seed + kind match
      expect(hostNet.stats.ordersSent).toBe(1);
      expect(guestNet.stats.ordersReceived).toBe(1);
      const rec = guestNet.receivedOrders[0]!;
      expect(rec.receivedAtMs - t0).toBeLessThan(200);
      expect(rec.order.kind).toBe(kind);
      expect(rec.order.seed).toBe(hostOrder.seed);
      expect(rec.order.at.x).toBeCloseTo(hostOrder.at.x, 2);
      expect(rec.order.at.z).toBeCloseTo(hostOrder.at.z, 2);
      expect(guestChipOrders).toHaveLength(1);

      // Exact seed determinism: both sides generate identical impact tables
      const hostImpacts = generateStrikeImpacts(hostOrder);
      const guestImpacts = generateStrikeImpacts(rec.order);
      expect(guestImpacts.length).toBe(hostImpacts.length);
      for (let i = 0; i < hostImpacts.length; i++) {
        expect(guestImpacts[i]!.x).toBeCloseTo(hostImpacts[i]!.x, 2);
        expect(guestImpacts[i]!.z).toBeCloseTo(hostImpacts[i]!.z, 2);
        expect(guestImpacts[i]!.radius).toBe(hostImpacts[i]!.radius);
      }

      // Advance time past all impacts on BOTH host and guest
      for (let step = 0; step < 180; step++) {
        hostEnv.ctx.time.elapsed += 0.1;
        guestEnv.ctx.time.elapsed += 0.1;
        hostEnv.strikes.update(0.1, true);
        guestNet.animate(0.1);
      }

      // CRITICAL: Guest NEVER self-applies strike damage locally!
      expect(guestEnv.guestTakeDamage).not.toHaveBeenCalled();
      expect(guestEnv.strikes.stats.playerHits).toBe(0);
      // Host authoritatively applies damage to the exposed guest proxy!
      expect(hostEnv.guestTakeDamage).toHaveBeenCalled();
      expect(hostEnv.strikes.stats.impacts).toBeGreaterThan(0);
      expect(guestEnv.strikes.stats.impacts).toBe(hostEnv.strikes.stats.impacts);

      hostNet.dispose();
      guestNet.dispose();
    },
  );

  it('respects roof safety on host for BOTH host and guest (0 hits under roof)', () => {
    const hostEnv = makeStrikeCtx({ isGuest: false, underRoof: true, playerPos: new THREE.Vector3(0, 0, 0), guestPos: new THREE.Vector3(1, 0, 0) });
    hostEnv.strikes.triggerStrike('bombs', { at: new THREE.Vector3(0, 0, 0), yaw: 0, seed: 42, force: true, forceAccurate: true });

    for (let step = 0; step < 160; step++) {
      hostEnv.ctx.time.elapsed += 0.1;
      hostEnv.strikes.update(0.1, true);
    }

    expect(hostEnv.strikes.stats.impacts).toBe(5);
    expect(hostEnv.hostTakeDamage).not.toHaveBeenCalled();
    expect(hostEnv.guestTakeDamage).not.toHaveBeenCalled();
    expect(hostEnv.strikes.stats.roofBlockedHits).toBeGreaterThanOrEqual(2);
  });

  it('syncs Strafe Jet shoot-down cancellation when guest shoots the jet down', () => {
    const hostEnv = makeStrikeCtx({ isGuest: false, underRoof: false });
    const guestEnv = makeStrikeCtx({ isGuest: true, underRoof: false });

    let guestRouter!: Router;
    let hostRouter!: Router;

    const hostW = makeWorld(true, {
      events: hostEnv.events,
      elapsed: 100,
      enemies: { outpost: { waves: { overtimeLoop: { strikes: hostEnv.strikes } } } },
      onSend: ev => {
        if ((ev as { t?: string }).t === 'otstrike') guestRouter.dispatch(ev as never, 'host', false, 0);
      },
    });
    const guestW = makeWorld(false, {
      events: guestEnv.events,
      elapsed: 100,
      enemies: { outpost: { waves: { overtimeLoop: { strikes: guestEnv.strikes } } } },
      onSend: ev => {
        if ((ev as { t?: string }).t === 'otstrike') hostRouter.dispatch(ev as never, 'guest1', true, 0);
      },
    });
    hostRouter = hostW.router;
    guestRouter = guestW.router;

    const hostNet = new OvertimeStrikesNet(hostW.w);
    const guestNet = new OvertimeStrikesNet(guestW.w);

    const guestCancels: number[] = [];
    guestEnv.events.on('overtime:strikeCancelled', ev => guestCancels.push(ev.id));

    const order = hostEnv.strikes.triggerStrike('strafe', { at: new THREE.Vector3(0, 0, 0), yaw: 0, seed: 99, force: true, forceAccurate: true })!;
    expect(order).not.toBeNull();
    const guestJet = guestEnv.strikes.jetOf(order.id);
    expect(guestJet).not.toBeNull();

    // Guest shoots the Strafe Jet -> forwards `otstrike: jethit` -> host downs jet -> broadcasts `otstrike: cancel (jetDown: true)`!
    guestJet!.damage(250, 'rifle');
    expect(guestNet.stats.jetHitsSent).toBe(1);
    expect(hostNet.stats.jetHitsApplied).toBe(1);
    expect(hostNet.stats.cancelsSent).toBe(1);
    expect(guestNet.stats.cancelsReceived).toBe(1);
    expect(guestCancels).toEqual([order.id]);
    expect(guestNet.receivedCancels[0]?.jetDown).toBe(true);
    expect(guestJet!.alive).toBe(false);

    // Advance past strafe window -> 0 impacts, 0 damage on both host & guest!
    for (let step = 0; step < 120; step++) {
      hostEnv.ctx.time.elapsed += 0.1;
      guestEnv.ctx.time.elapsed += 0.1;
      hostEnv.strikes.update(0.1, true);
      guestNet.animate(0.1);
    }
    expect(hostEnv.strikes.stats.impacts).toBe(0);
    expect(guestEnv.strikes.stats.impacts).toBe(0);
    expect(hostEnv.hostTakeDamage).not.toHaveBeenCalled();
    expect(hostEnv.guestTakeDamage).not.toHaveBeenCalled();

    hostNet.dispose();
    guestNet.dispose();
  });

  it('catches up a late-joining guest with active strikes and elapsed age', () => {
    const hostEnv = makeStrikeCtx({ isGuest: false });
    const hostW = makeWorld(true, {
      events: hostEnv.events,
      elapsed: 100,
      enemies: { outpost: { waves: { overtimeLoop: { strikes: hostEnv.strikes } } } },
    });
    const hostNet = new OvertimeStrikesNet(hostW.w);

    hostEnv.strikes.triggerStrike('rocket', { at: new THREE.Vector3(8, 0, -6), yaw: 0.4, seed: 777, force: true, forceAccurate: true });
    hostW.w.ctx.time.elapsed = 101.5;
    hostW.sent.length = 0;

    hostNet.catchUp('latePeer');
    expect(hostW.sent).toHaveLength(1);
    const ev = hostW.sent[0]!.ev as Extract<OvertimeStrikesEvent, { op: 'order' }>;
    expect(hostW.sent[0]!.to).toBe('latePeer');
    expect(ev.op).toBe('order');
    expect(ev.kind).toBe('rocket');
    expect(ev.age).toBeCloseTo(1.5, 2);

    hostNet.dispose();
  });
});

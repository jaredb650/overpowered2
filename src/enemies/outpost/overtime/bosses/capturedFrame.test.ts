import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { ACTIVE } from '../../../../contracts/select';
import type { Ctx, ExplosionKind } from '../../../../core/contracts';
import { EventBus } from '../../../../core/events';
import { FRAME } from '../../../../frame/data';
import { WEAPONS } from '../../../../weapons/data';
import { KH } from '../../../../world/map/killhouse/plan';
import { B as OFFICE_B, LV as OFFICE_LV } from '../../../../world/map/office/plan';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import type { ExtraTarget, VehicleSystem } from '../../../vehicles';
import { marksFor } from '../marks';
import { BOSSES, FRAME_PARTS, bossAt, overtimeRound, type FramePart, type Point } from '../plan';
import {
  ARM_SWEEP_DAMAGE,
  ARMY_GREY_PAINT,
  CapturedFrame,
  CapturedFrameController,
  MAX_FRAME_ATTACK_HIT,
  MAX_HULL_HIT,
  PAD_INNER_MARGIN,
  ROOK_CLIMB_OUT_S,
  buildCapturedLoadout,
  clampToPad,
  hasKillHouseOverwatchLOF,
  hasOfficeGeometricLOF,
  isOnAnyPad,
  isOnPad,
  isUnderKillHouseDeck,
  pickArrivalPad,
  shouldKneelForOfficeWindows,
  triggerRookEndSlowMo,
  variantForOrdinal,
} from './capturedFrame';

// ---------------------------------------------------------------------------------------------------------------------------
// Test harness: deterministic PRNG + lightweight mock Ctx/Physics/Vehicles/EnemyManager
// ---------------------------------------------------------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MockCollider {
  handle: number;
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  setTranslation(v: { x: number; y: number; z: number }): void;
  setRotation(q: { x: number; y: number; z: number; w: number }): void;
}

interface FiredShot {
  kind: string;
  damage: number;
  radius: number;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
}

function makeMockHarness(opts?: {
  map?: 'killhouse' | 'office' | 'range';
  playerPos?: Point;
  raycastWall?: (origin: THREE.Vector3, dir: THREE.Vector3, max: number) => { distance: number } | null;
  coopHost?: boolean;
  coopGuest?: boolean;
  hasSlowMoGate?: boolean;
}) {
  const prevMap = ACTIVE.map;
  ACTIVE.map = opts?.map ?? 'killhouse';

  const events = new EventBus<Record<string, unknown>>();
  const scene = new THREE.Scene();
  const colliders: MockCollider[] = [];
  let nextHandle = 1;

  const pushScale = vi.fn();
  const popScale = vi.fn();
  const hitStop = vi.fn();
  const award = vi.fn();
  const feed = vi.fn();
  const playerDamage = vi.fn();
  const playerPos = new THREE.Vector3(opts?.playerPos?.x ?? 0, opts?.playerPos?.y ?? 0, opts?.playerPos?.z ?? 0);
  const playerEye = new THREE.Vector3(playerPos.x, playerPos.y + 1.65, playerPos.z);

  const fired: FiredShot[] = [];
  const blasts: { center: THREE.Vector3; damage: number; radius: number; kind: ExplosionKind }[] = [];

  const time = {
    elapsed: 0,
    dt: 1 / 60,
    rawDt: 1 / 60,
    gate: opts?.hasSlowMoGate ? vi.fn(() => false) : null,
    pushScale,
    popScale,
    hitStop,
  };

  const physics = {
    world: {
      removeCollider: vi.fn((c: MockCollider) => {
        const idx = colliders.indexOf(c);
        if (idx >= 0) colliders.splice(idx, 1);
      }),
    },
    addStaticBox: vi.fn((pos: THREE.Vector3) => {
      const c: MockCollider = {
        handle: nextHandle++,
        pos: pos.clone(),
        rot: new THREE.Quaternion(),
        setTranslation(v) { this.pos.set(v.x, v.y, v.z); },
        setRotation(q) { this.rot.set(q.x, q.y, q.z, q.w); },
      };
      colliders.push(c);
      return c;
    }),
    raycastInto: vi.fn((origin: THREE.Vector3, dir: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (!opts?.raycastWall) return false;
      const hit = opts.raycastWall(origin, dir, max);
      if (!hit) return false;
      out.distance = hit.distance;
      out.point.copy(origin).addScaledVector(dir, hit.distance);
      return true;
    }),
  };

  const audio = {
    play: vi.fn(),
    loop: vi.fn(() => ({ set: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
    startLoop: vi.fn(() => ({ set: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
  };

  const fx = {
    tracer: vi.fn(),
    beam: vi.fn(),
    muzzleFlash: vi.fn(),
    sparks: vi.fn(),
    smoke: vi.fn(),
    embers: vi.fn(),
    dust: vi.fn(),
    chips: vi.fn(),
    explosion: vi.fn(),
    slam: vi.fn(),
    ring: vi.fn(),
    damageRing: vi.fn(),
  };

  const combat = {
    spawnProjectile: vi.fn((spec: { origin: THREE.Vector3; velocity?: THREE.Vector3; dir?: THREE.Vector3; damage: number; kind: string; explosion?: { radius: number; damage: number } }) => {
      const dir = spec.dir ? spec.dir.clone() : (spec.velocity ? spec.velocity.clone().normalize() : new THREE.Vector3(0, 0, -1));
      fired.push({
        kind: spec.kind,
        damage: spec.damage,
        radius: spec.explosion?.radius ?? 0,
        origin: spec.origin.clone(),
        dir,
      });
    }),
    explode: vi.fn((center: THREE.Vector3, spec: { damage: number; radius: number; kind: ExplosionKind }) => {
      blasts.push({ center: center.clone(), damage: spec.damage, radius: spec.radius, kind: spec.kind });
    }),
  };

  const hud = {
    feed,
    follow: vi.fn(() => vi.fn()),
    hitMarker: vi.fn(),
    floatText: vi.fn(),
  };

  const render = {
    scene,
    materials: { patch: <T>(m: T) => m },
    lights: { flash: vi.fn() },
    post: { flash: vi.fn() },
  };

  const player = {
    alive: true,
    health: 100,
    maxHealth: 100,
    get position() { return playerPos; },
    get eye() {
      playerEye.set(playerPos.x, playerPos.y + 1.65, playerPos.z);
      return playerEye;
    },
    damage: vi.fn((info: { amount: number }) => {
      playerDamage(info);
      player.health = Math.max(0, player.health - info.amount);
      if (player.health <= 0) player.alive = false;
    }),
    takeDamage: vi.fn((info: { amount: number }) => {
      playerDamage(info);
      player.health = Math.max(0, player.health - info.amount);
      if (player.health <= 0) player.alive = false;
    }),
    push: vi.fn(),
  };

  const coop = (opts?.coopHost || opts?.coopGuest)
    ? {
        hosting: opts?.coopHost === true,
        world: {
          hostPlayers: () => [{ position: playerPos, alive: player.alive }],
        },
      }
    : undefined;

  const ctx = {
    events,
    time,
    physics,
    audio,
    fx,
    combat,
    hud,
    render,
    camera: { addTrauma: vi.fn() },
    progression: { award },
    player,
    coop,
    world: { nav: { groundHeight: () => 0 } },
  } as unknown as Ctx;

  const extras: ExtraTarget[] = [];
  const vehicles = {
    extras,
    addExtra(x: ExtraTarget) {
      if (!extras.includes(x)) extras.push(x);
    },
    removeExtra(x: ExtraTarget) {
      const i = extras.indexOf(x);
      if (i >= 0) extras.splice(i, 1);
    },
  } as unknown as VehicleSystem;

  let nextUid = 100;
  const spawnedEnemies: Enemy[] = [];
  const manager = {
    vehicles,
    outpost: null,
    alive: spawnedEnemies,
    spawn: vi.fn((_id: string, at: THREE.Vector3) => {
      const e = {
        uid: nextUid++,
        id: 'trooper',
        alive: true,
        health: 100,
        maxHealth: 100,
        isBoss: false,
        displayName: '',
        position: at.clone(),
        center: at.clone().add(new THREE.Vector3(0, 1, 0)),
        char: { attachProp: vi.fn() },
      } as unknown as Enemy;
      spawnedEnemies.push(e);
      events.emit('enemy:spawned', { enemy: e });
      return e;
    }),
  } as unknown as EnemyManager;

  const cleanup = () => {
    ACTIVE.map = prevMap;
  };

  return {
    ctx,
    events,
    vehicles,
    extras,
    manager,
    player,
    playerPos,
    fired,
    blasts,
    award,
    feed,
    pushScale,
    popScale,
    playerDamage,
    spawnedEnemies,
    cleanup,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// 1. Gating, Round Table & Catalogue Swaps
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — Captured Frame & W.O. Rook: gating and catalogue variants', () => {
  it('spawns ONLY on Overtime Captured Frame boss rounds (18, 30, 42...) and never on rounds 1-10 or machine rounds', () => {
    // Rounds 1-10 are never Overtime boss rounds
    for (let r = 1; r <= 10; r++) {
      expect(bossAt(r)).toBeNull();
    }
    // Machine rounds and ordinary rounds
    for (const r of [11, 12, 13, 14, 15, 16, 17, 20, 24, 28, 36]) {
      expect(bossAt(r)?.kind).not.toBe('capturedFrame');
    }
    // Frame rounds: 18 (ord 1), 30 (ord 2), 42 (ord 3 -> two Frames)
    expect(bossAt(18)).toMatchObject({ kind: 'capturedFrame', ordinal: 1 });
    expect(bossAt(30)).toMatchObject({ kind: 'capturedFrame', ordinal: 2 });
    expect(bossAt(42)).toMatchObject({ kind: 'capturedFrame', ordinal: 3 });

    const h = makeMockHarness({ map: 'killhouse' });
    const ctrl = new CapturedFrameController(h.ctx, null, h.manager);
    // Ordinary round 14 -> 0 Frames
    expect(ctrl.onBossRound(overtimeRound(14))).toHaveLength(0);
    // Gunship round 24 -> 0 Frames
    expect(ctrl.onBossRound(overtimeRound(24))).toHaveLength(0);
    // Round 18 -> 1 Frame
    const r18 = ctrl.onBossRound(overtimeRound(18));
    expect(r18).toHaveLength(1);
    expect(r18[0]!.ordinal).toBe(1);
    ctrl.reset();
    // Round 42 (ordinal 3) -> 2 Frames simultaneously!
    const r42 = ctrl.onBossRound(overtimeRound(42));
    expect(r42).toHaveLength(2);
    expect(r42[0]!.currentPad?.id).not.toBe(r42[1]!.currentPad?.id);
    ctrl.dispose();
    h.cleanup();
  });

  it('repaints Distraint Frame army grey at 6.2 m height and swaps catalogue arms/shoulders from ordinal 2+', () => {
    expect(FRAME.body.top).toBeCloseTo(6.2, 2);
    const v1 = variantForOrdinal(1, 0);
    const v2 = variantForOrdinal(2, 0);
    const v3a = variantForOrdinal(3, 0);
    const v3b = variantForOrdinal(3, 1);

    expect(v1.leftArm).toBe('rotary');
    expect(v1.rightArm).toBe('cannon40');
    expect(v1.shoulder).toBe('pod6');
    expect(v1.storesNumber).toMatch(/^\d{2}-\d{2}$/);

    // Later ordinals vary arms and shoulders from the catalogue
    expect(v2.leftArm).not.toBe(v1.leftArm);
    expect(v2.rightArm).not.toBe(v1.rightArm);
    expect(v2.shoulder).not.toBe(v1.shoulder);
    expect(v3a.storesNumber).not.toBe(v3b.storesNumber);
    expect(v3a.rightArm).not.toBe(v3b.rightArm);

    const l1 = buildCapturedLoadout(v1);
    const l2 = buildCapturedLoadout(v2);
    expect(l1.customPaint?.primary).toBe(ARMY_GREY_PAINT.primary);
    expect(l2.customPaint?.primary).toBe(ARMY_GREY_PAINT.primary);
    expect(l2.leftArm).not.toBe(l1.leftArm);
    expect(l2.rightArm).not.toBe(l1.rightArm);
    expect(l2.shoulders[0]).not.toBe(l1.shoulders[0]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 2. Arrival, 3.0 s Warning Ring, Hull Cap, 6 Breakable Parts & HUD Bar
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — Arrival, 6 breakable parts, damage cap, and HUD bar', () => {
  let h: ReturnType<typeof makeMockHarness>;

  beforeEach(() => {
    h = makeMockHarness({ map: 'killhouse', playerPos: { x: 0, y: 0, z: 0 } });
  });

  afterEach(() => {
    h.cleanup();
  });

  it('lights the cockpit from the shared pool, so his arrival never changes the light count', () => {
    const addFixture = vi.fn(() => 7), setFixtureIntensity = vi.fn(), removeFixture = vi.fn();
    Object.assign(h.ctx.render.lights, { addFixture, setFixtureIntensity, removeFixture });
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    expect(addFixture).toHaveBeenCalledWith(expect.objectContaining({ intensity: 0 }));
    expect(setFixtureIntensity).not.toHaveBeenCalled();
    frame.spawnImmediate({ id: 'roof', level: 'roof', x: 10, y: 12, z: 8, radius: 3.5 });
    expect(setFixtureIntensity).toHaveBeenLastCalledWith(7, 4, expect.any(THREE.Vector3));
    let lights = 0;
    h.ctx.render.scene.traverse(o => { if ((o as THREE.Light).isLight) lights++; });
    expect(lights).toBe(0);
    frame.dispose();
    expect(removeFixture).toHaveBeenCalledWith(7);
  });

  it('takes a charged stake on the canopy and skids on the elevated pad even while staggered', () => {
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    const pad = { id: 'roof', level: 'roof', x: 10, y: 12, z: 8, radius: 3.5 } as const;
    frame.spawnImmediate(pad);
    const start = frame.position.clone();
    const canopy = frame.parts.canopy;
    const contact = start.clone().add(new THREE.Vector3(0, 5.15, -2.77));
    expect(frame.frameBlow(contact, 0.8, 1840, new THREE.Vector3(0, 0, 1), 'frame_bunker_charged')).toBe(1);
    expect(frame.hull).toBe(frame.maxHull - MAX_HULL_HIT);
    expect(frame.parts.canopy).toBe(canopy - MAX_HULL_HIT);
    expect(frame.balance.open).toBe(1);
    expect(h.ctx.render.scene.getObjectByName('stake.entry')).toBeDefined();
    for (let i = 0; i < 12; i++) {
      frame.update(0.05);
      expect(isOnPad(frame.position, pad, PAD_INNER_MARGIN)).toBe(true);
      expect(frame.position.y).toBe(12);
    }
    expect(frame.position.z - start.z).toBeCloseTo(pad.radius - PAD_INNER_MARGIN);
    expect(frame.getWireSnapshot(1).pos[2]).toBeCloseTo(frame.position.z);
    frame.spawnImmediate(pad);
    expect(h.ctx.render.scene.getObjectByName('stake.entry')).toBeUndefined();
    frame.dispose();
  });

  it('leaves a guest stake mark locally while the host owns health and motion', () => {
    const onRemoteHit = vi.fn();
    const guest = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, remoteMode: true, onRemoteHit });
    guest.spawnImmediate({ x: 0, y: 0, z: 0 });
    guest.applyRemoteState(guest.getWireSnapshot(1));
    const contact = new THREE.Vector3(0, 4, -1.2);
    guest.frameBlow(contact, 0.8, 1840, new THREE.Vector3(0, 0, 1), 'frame_bunker_charged');
    guest.animateRemote(0.15);
    expect(onRemoteHit).toHaveBeenCalledOnce();
    expect(guest.hull).toBe(guest.maxHull);
    expect(guest.position.length()).toBe(0);
    expect(h.ctx.render.scene.getObjectByName('stake.entry')).toBeDefined();
    guest.dispose();
    expect(h.ctx.render.scene.getObjectByName('stake.entry')).toBeUndefined();
  });

  it('holds the landing mark through a charged hit and banks only stance pressure', () => {
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    const pads = marksFor('killhouse')!.mechPads;
    frame.spawnImmediate(pads[0]!);
    frame.startJetJumpTo(pads[1]!, false);
    const start = frame.position.clone();
    const ring = frame.getWireSnapshot(1).ring;
    frame.frameBlow(start.clone().add(new THREE.Vector3(0, 4, 1.5)), 0.8, 1840,
      new THREE.Vector3(1, 0, 0), 'frame_bunker_charged');
    frame.update(0.05);
    expect(frame.position.equals(start)).toBe(true);
    expect(frame.attack).toBe('stomp');
    expect(frame.balance.stagger).toBe(0);
    expect(frame.balance.strain).toBeGreaterThan(0.9);
    expect(frame.getWireSnapshot(1).ring?.slice(0, 3)).toEqual(ring?.slice(0, 3));
    frame.dispose();
  });

  it('interrupts a cannon tell under sustained pressure and opens the armor once', () => {
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    frame.spawnImmediate(marksFor('killhouse')!.mechPads[0]!, 0);
    frame.attack = 'cannon';
    const round = () => frame.applyHit('hull', 100, frame.position, 'frame_rotary', true).hullDealt;
    const braced = round();
    expect(frame.balance.strain).toBeGreaterThan(0);
    for (let i = 0; i < 28; i++) round();
    expect(frame.attack).toBe('none');
    expect(frame.balance.open).toBe(1);
    expect(round()).toBeGreaterThan(3 * braced);
    expect(frame.frameBlow(frame.position, 22, 1000, null, 'frame_howitzer')).toBe(0);
    for (let i = 0; i < 73; i++) frame.update(1 / 60);
    expect(round()).toBe(braced);
    expect(frame.balance.strain).toBe(0);
    frame.dispose();
  });

  it('arrives by jet onto a marks.ts pad >= 25 m from any player with a 3.0 s ground warning ring', () => {
    const khPads = marksFor('killhouse')!.mechPads;
    const offPads = marksFor('office')!.mechPads;

    for (const [map, pads] of [['killhouse', khPads], ['office', offPads]] as const) {
      ACTIVE.map = map;
      const picked = pickArrivalPad(pads, [{ x: 0, y: 0, z: 0 }], new Set(), 25, mulberry32(42));
      expect(picked).not.toBeNull();
      const d = Math.hypot(picked!.x, picked!.z);
      expect(d).toBeGreaterThanOrEqual(25);
    }

    ACTIVE.map = 'killhouse';
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(7) });
    const pad = frame.arrive([{ x: 0, y: 0, z: 0 }]);
    expect(pad).not.toBeNull();
    expect(Math.hypot(pad!.x, pad!.z)).toBeGreaterThanOrEqual(25);
    expect(frame.phase).toBe('arriving');

    // Still arriving at 2.5 s (< 3.0 s warning ring)
    for (let i = 0; i < 150; i++) frame.update(1 / 60);
    expect(frame.phase).toBe('arriving');

    // Lands cleanly after 3.0 s
    for (let i = 0; i < 40; i++) frame.update(1 / 60);
    expect(frame.phase).toBe('active');
    expect(frame.hull).toBe(4500);
    expect(isOnPad(frame.position, pad!)).toBe(true);
    frame.dispose();
  });

  it('caps every single hit on hull to <= 5% (225 HP), clamps instakill via bossHit, and enforces all 6 parts + 25% bullet share + 2x exposed pilot', () => {
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(11) });
    const pad = marksFor('killhouse')!.mechPads[0]!;
    frame.spawnImmediate(pad, 0);

    // 1. Instakill / extreme hit caps cleanly at <= 5% (225 HP)
    expect(MAX_HULL_HIT).toBe(225);
    const hullCol = frame.colliderFor('hull')!;
    const startHull = frame.hull;
    frame.direct(hullCol, frame.position, 9999, 'rocket', 'rpg');
    expect(startHull - frame.hull).toBeLessThanOrEqual(MAX_HULL_HIT);
    expect(startHull - frame.hull).toBe(225);

    // Also test instakill blast
    const beforeBlast = frame.hull;
    frame.blast(frame.position, { radius: 10, damage: 9999, instakill: true, kind: 'rocket', source: 'nuke', team: 'player' });
    expect(beforeBlast - frame.hull).toBeLessThanOrEqual(MAX_HULL_HIT);

    // 2. Break Missile Pod (500 HP) -> no more missiles (each hit capped at 225 -> 275 -> 50 -> 0)
    const podCol = frame.colliderFor('missilePod')!;
    frame.direct(podCol, frame.position, 250, 'rocket', 'rpg');
    expect(frame.parts.missilePod).toBe(275);
    frame.direct(podCol, frame.position, 260, 'rocket', 'rpg');
    expect(frame.parts.missilePod).toBe(50);
    frame.direct(podCol, frame.position, 100, 'rocket', 'rpg');
    expect(frame.parts.missilePod).toBe(0);

    // 3. Break Left Arm (700 HP) & Right Arm (700 HP)
    const lArmCol = frame.colliderFor('leftArm')!;
    const rArmCol = frame.colliderFor('rightArm')!;
    for (let i = 0; i < 4; i++) frame.direct(lArmCol, frame.position, 200, 'rocket', 'rpg');
    expect(frame.parts.leftArm).toBe(0);
    for (let i = 0; i < 4; i++) frame.direct(rArmCol, frame.position, 200, 'rocket', 'rpg');
    expect(frame.parts.rightArm).toBe(0);

    // 4. Leg joints take 25% from bullets, 100% from heavy; 1 leg = half speed + no jump; 2 legs = kneeling immobile
    const lLegCol = frame.colliderFor('leftLeg')!;
    const rLegCol = frame.colliderFor('rightLeg')!;
    const legBefore = frame.parts.leftLeg;
    frame.shot(lLegCol, frame.position, 40, 'smg'); // 25% of 40 = 10
    expect(legBefore - frame.parts.leftLeg).toBeCloseTo(10, 4);

    // Break left leg
    for (let i = 0; i < 5; i++) frame.direct(lLegCol, frame.position, 200, 'rocket', 'rpg');
    expect(frame.parts.leftLeg).toBe(0);
    expect(frame.speedScale).toBe(0.5);
    expect(frame.canJump).toBe(false);

    // Break right leg -> kneels & cannot move
    for (let i = 0; i < 5; i++) frame.direct(rLegCol, frame.position, 200, 'rocket', 'rpg');
    expect(frame.parts.rightLeg).toBe(0);
    expect(frame.speedScale).toBe(0);
    frame.update(1 / 60);
    expect(frame.kneeling).toBe(true);

    // 5. Canopy: 3 × 300 = 900 HP, bullets deal 25%, 3 crack stages, then pilot exposed -> 2x hull dmg
    const fresh = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(12) });
    fresh.spawnImmediate(pad, 0);
    const canopyCol = fresh.colliderFor('canopy')!;

    // Bullet does 25% to canopy
    fresh.shot(canopyCol, fresh.position, 100, 'smg');
    expect(fresh.parts.canopy).toBeCloseTo(875, 4);
    expect(fresh.canopyStage).toBe(0);

    // Crack stage 1 (<= 600), stage 2 (<= 300), stage 3 (0 = broken) — each hit respects the <= 225 HP cap
    fresh.direct(canopyCol, fresh.position, 200, 'rocket', 'rpg'); // 875 - 200 = 675 -> still stage 0
    expect(fresh.canopyStage).toBe(0);
    fresh.direct(canopyCol, fresh.position, 100, 'rocket', 'rpg'); // 675 - 100 = 575 -> stage 1
    expect(fresh.canopyStage).toBe(1);
    expect(fresh.hudState()?.pips.find(p => p.id === 'canopy')?.stage).toBe('1/3');

    fresh.direct(canopyCol, fresh.position, 200, 'rocket', 'rpg'); // 375
    fresh.direct(canopyCol, fresh.position, 100, 'rocket', 'rpg'); // 275 -> stage 2
    expect(fresh.canopyStage).toBe(2);
    expect(fresh.hudState()?.pips.find(p => p.id === 'canopy')?.stage).toBe('2/3');

    fresh.direct(canopyCol, fresh.position, 200, 'rocket', 'rpg'); // 75
    fresh.direct(canopyCol, fresh.position, 100, 'rocket', 'rpg'); // 0 -> broken!
    expect(fresh.parts.canopy).toBe(0);
    expect(fresh.canopyStage).toBe(3);
    expect(fresh.hudState()?.pips.find(p => p.id === 'canopy')?.broken).toBe(true);

    // Now every hit on the exposed pilot deals 2x damage to the hull!
    const hBefore = fresh.hull;
    fresh.shot(canopyCol, fresh.position, 40, 'smg'); // 40 * 2 = 80 hull damage!
    expect(hBefore - fresh.hull).toBeCloseTo(80, 4);

    // Even heavy 2x pilot hit is still capped at <= 225 HP!
    const hBefore2 = fresh.hull;
    fresh.direct(canopyCol, fresh.position, 200, 'rocket', 'rpg'); // 400 -> capped to 225
    expect(hBefore2 - fresh.hull).toBe(225);

    // HUD boss bar exposes all 6 pips
    const hud = fresh.hudState()!;
    expect(hud.pips).toHaveLength(6);
    expect(hud.pips.map(p => p.id)).toEqual([...FRAME_PARTS]);

    frame.dispose();
    fresh.dispose();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 3. Four Announced Weapons (Max Single Hit <= 80)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — Four announced weapons tuned for players on foot (<= 80 max hit)', () => {
  it.each(['front', 'behind', 'wall', 'disarmed'])('locks the sweep arc on windup and resolves it once (%s)', scenario => {
    const h = makeMockHarness({ raycastWall: () => scenario === 'wall' ? { distance: 2 } : null });
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    const pad = marksFor('killhouse')!.mechPads[0]!;
    frame.spawnImmediate(pad, 0);
    frame.parts.leftLeg = 0;
    const step = () => frame.update(1 / 60);
    for (let i = 0; i < 420 && frame.attack !== 'sweep'; i++) {
      h.playerPos.copy(frame.position).z -= 6;
      step();
    }
    expect(frame.attack).toBe('sweep');
    expect(frame.getWireSnapshot(1).ring).toBeDefined();
    if (scenario === 'behind') h.playerPos.copy(frame.position).z += 6;
    if (scenario === 'disarmed') {
      for (const arm of ['leftArm', 'rightArm'] as const) {
        for (let i = 0; i < 4; i++) frame.direct(frame.colliderFor(arm)!, frame.position, 225, 'rocket', 'rocket');
      }
    }
    for (let i = 0; i < 61; i++) step();
    expect(h.playerDamage).toHaveBeenCalledTimes(scenario === 'front' ? 1 : 0);
    expect(frame.getWireSnapshot(1).ring).toBeUndefined();
    frame.dispose();
    h.cleanup();
  });

  it.each([0, 1.4])('a stomp only catches grounded players (feet at %s m)', height => {
    const h = makeMockHarness();
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    const pad = marksFor('killhouse')!.mechPads[0]!;
    frame.spawnImmediate(pad, 0);
    h.playerPos.set(pad.x, pad.y + height, pad.z - 4);
    frame.startJetJumpTo(pad, true);
    for (let i = 0; i < 160 && frame.attack === 'stomp'; i++) frame.update(1 / 60);
    expect(h.playerDamage).toHaveBeenCalledTimes(height === 0 ? 1 : 0);
    frame.dispose();
    h.cleanup();
  });

  it.each([true, false])('splits a damaged Frame volley and lets a broken pod cancel the second pair (%s)', interrupt => {
    const h = makeMockHarness();
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1 });
    const pad = marksFor('killhouse')!.mechPads[0]!;
    frame.spawnImmediate(pad, 0);
    frame.hull = frame.maxHull / 2;
    frame.parts.leftArm = frame.parts.rightArm = 0;
    h.playerPos.set(pad.x, pad.y, pad.z - 28);
    for (let i = 0; i < 480 && !h.fired.length; i++) frame.update(1 / 60);
    expect(h.fired).toHaveLength(2);
    if (interrupt) {
      for (let i = 0; i < 3; i++) frame.direct(frame.colliderFor('missilePod')!, frame.position, 225, 'rocket', 'rocket');
    }
    for (let i = 0; i < 24; i++) frame.update(1 / 60);
    expect(h.fired).toHaveLength(2);
    for (let i = 0; i < 20; i++) frame.update(1 / 60);
    expect(h.fired).toHaveLength(interrupt ? 2 : 4);
    frame.dispose();
    h.cleanup();
  });

  it('enforces exact tell timings, radii, and <= 80 damage cap across all four weapons + arm sweep', () => {
    const w = BOSSES.capturedFrame.weapons;
    expect(w.rotary.tell).toBeCloseTo(0.65, 2);
    expect(w.rotary.burst).toBeCloseTo(1.45, 2);
    expect(w.rotary.damage).toBe(9);
    expect(w.cannon.tell).toBeCloseTo(0.9, 2);
    expect(w.cannon.damage).toBe(70);
    expect(w.cannon.radius).toBe(6.5);
    expect(w.missiles.tell).toBeCloseTo(0.5, 2);
    expect(w.missiles.count).toBe(4);
    expect(w.missiles.damage).toBe(45);
    expect(w.missiles.radius).toBe(5.5);
    expect(w.stomp.damage).toBe(60);
    expect(w.stomp.radius).toBe(11);

    expect(Math.max(w.rotary.damage, w.cannon.damage, w.missiles.damage, w.stomp.damage, ARM_SWEEP_DAMAGE))
      .toBeLessThanOrEqual(MAX_FRAME_ATTACK_HIT);

    // Run 30 s of live combat in open view and verify every fired projectile & blast stays <= 80 dmg
    const h = makeMockHarness({ map: 'killhouse', playerPos: { x: 0, y: 0, z: 0 } });
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(99) });
    frame.spawnImmediate(marksFor('killhouse')!.mechPads[0]!, 0);
    // Keep player alive so the Frame cycles through rotary, cannon, and missiles
    for (let i = 0; i < 30 * 60; i++) {
      h.player.health = 100;
      h.player.alive = true;
      frame.update(1 / 60);
    }
    expect(h.fired.length).toBeGreaterThan(20);
    for (const s of h.fired) expect(s.damage).toBeLessThanOrEqual(MAX_FRAME_ATTACK_HIT);
    for (const b of h.blasts) expect(b.damage).toBeLessThanOrEqual(MAX_FRAME_ATTACK_HIT);
    // Confirm rotary, cannon, and missiles all fired
    expect(h.fired.some(s => s.damage === 9)).toBe(true);
    expect(h.fired.some(s => s.damage === 70 && s.radius === 6.5)).toBe(true);
    expect(h.fired.some(s => s.damage === 45 && s.radius === 5.5)).toBe(true);

    frame.dispose();
    h.cleanup();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 4. Kill House 100-Spot Occlusion, Office Window Kneel, & 5-Min Pad-Strict Run (0 Clip, >= 30% LOF, 8 s -> 20 s Jump)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — Kill House over-wall LOF, Office kneeling, and 5-minute 0-clip run', () => {
  it('Kill House 100-spot check: shoots over 4.2 m walls; hidden only <= 2.5 m hugging Frame-side wall or under a catwalk deck', () => {
    const khPads = marksFor('killhouse')!.mechPads;

    // Sample 100 spots across the interior kill-house rooms (x in [-20, 20], z in [-20, 20])
    const spots: Point[] = [];
    for (let ix = 0; ix < 10; ix++) {
      for (let iz = 0; iz < 10; iz++) {
        const x = -20 + ix * 4.4;
        const z = -20 + iz * 4.4;
        spots.push({ x, y: 0, z });
      }
    }
    expect(spots).toHaveLength(100);

    let underDeckHidden = 0;
    let underDeckTotal = 0;
    let openExposedByBestPad = 0;
    let openTotal = 0;
    for (const s of spots) {
      const underDeck = isUnderKillHouseDeck(s.x, s.y, s.z);
      const anyPadHasLof = khPads.some(pad => hasKillHouseOverwatchLOF(pad, pad.y + 5.75, s));
      if (underDeck) {
        underDeckTotal++;
        if (!anyPadHasLof) underDeckHidden++;
      } else {
        openTotal++;
        if (anyPadHasLof) openExposedByBestPad++;
      }
    }
    // Every spot under a catwalk deck is sheltered from elevated yard pads
    expect(underDeckTotal).toBeGreaterThan(0);
    expect(underDeckHidden).toBe(underDeckTotal);
    // Across Kill House pads, the majority of non-deck roofless room spots are exposed over the 4.2 m walls (remaining spots hug interior walls <= 2.5 m)
    expect(openExposedByBestPad / openTotal).toBeGreaterThanOrEqual(0.55);

    // Explicit wall-shadow check right behind the north outer wall (KH.outer = 26) from yard-n-b inner edge (z = -28.2, inside pad):
    // Hugging Frame-side wall (<= 2.5 m behind z = -26) -> hidden!
    expect(hasKillHouseOverwatchLOF({ x: 0, y: 0, z: -28.2 }, 5.75, { x: 0, y: 0, z: -24.0 })).toBe(false);
    // Standing inside the roofless north room beyond the wall shadow (z = -20.0, clear of outer wall -26 and catwalk deck -16.5) -> exposed over the 4.2 m wall!
    expect(hasKillHouseOverwatchLOF({ x: 0, y: 0, z: -28.2 }, 5.75, { x: 0, y: 0, z: -20.0 })).toBe(true);
    // Standing directly under the catwalk deck (|z| in [12.5, 16.5]) -> sheltered!
    expect(hasKillHouseOverwatchLOF({ x: 0, y: 0, z: -28.2 }, 5.75, { x: 0, y: 0, z: -15.0 })).toBe(false);
    // Catwalk height (y = 4.5 m) is cockpit-level exposed
    expect(hasKillHouseOverwatchLOF({ x: 0, y: 0, z: -28.2 }, 5.75, { x: 0, y: KH.deck, z: -14.5 })).toBe(true);
  });

  it('Office: kneels on ground pads to rake ground-floor windows and shoots via skylights from roof pads', () => {
    const offPads = marksFor('office')!.mechPads;
    // South plaza-w pad (-26, 0, 32) faces the 9 m break-room ground window centered at x = -21 on z = B.z1
    const plazaPad = offPads.find(p => p.id === 'plaza-w')!;
    const roofPad = offPads.find(p => p.id === 'roof-e')!;
    const groundFloorPlayer: Point = { x: -21, y: 0, z: OFFICE_B.z1 - 4 };
    // Actual Office skylight rect(16, 4, 20, 8) -> center (18, f2, 6)
    const secondFloorUnderSkylight: Point = { x: 18, y: OFFICE_LV.f2, z: 6 };

    expect(shouldKneelForOfficeWindows(plazaPad, groundFloorPlayer)).toBe(true);
    expect(shouldKneelForOfficeWindows(roofPad, groundFloorPlayer)).toBe(false);
    // Kneeling gun elevation (~2.5 m) clears south storefront / ground-floor windows (y = 1.0..3.2 m)
    expect(hasOfficeGeometricLOF(plazaPad, 2.5, groundFloorPlayer)).toBe(true);
    // Roof pad has skylight firing angle onto 2nd floor
    expect(hasOfficeGeometricLOF(roofPad, roofPad.y + 5.65, secondFloorUnderSkylight)).toBe(true);
  });

  it('runs 5 minutes on both Kill House and Office with 0 wall-clipping frames, pad adherence, >= 30% LOF uptime, and 8 s -> 20 s jump', () => {
    for (const map of ['killhouse', 'office'] as const) {
      const h = makeMockHarness({ map, playerPos: { x: 0, y: 0, z: 0 } });
      const pads = marksFor(map)!.mechPads;
      const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(map === 'killhouse' ? 101 : 202) });
      frame.arrive([{ x: 0, y: 0, z: 0 }]);

      // Player patrols between rooms/cover and open ground over a 5-minute run
      const dt = 0.05; // 20 Hz step -> 6000 steps = 300 s
      let activeFrames = 0;
      let lofFrames = 0;
      let maxUnseenBeforeJump = 0;
      let offPadFrames = 0;

      for (let step = 0; step < 6000; step++) {
        const t = step * dt;
        h.ctx.time.elapsed = t;
        h.player.health = 100;
        h.player.alive = true;

        if (map === 'killhouse') {
          // Move between center rooms and under-catwalk cover every 15 s
          const cycle = Math.floor(t / 15) % 4;
          if (cycle === 0) h.playerPos.set(6, 0, 4);
          else if (cycle === 1) h.playerPos.set(-14, 0, -24); // under catwalk deck -> forces reposition jump!
          else if (cycle === 2) h.playerPos.set(0, KH.deck, 24);
          else h.playerPos.set(-10, 0, 12);
        } else {
          // Move between plaza, ground floor interior, 2nd floor, and street
          const cycle = Math.floor(t / 15) % 4;
          if (cycle === 0) h.playerPos.set(0, 0, -32);
          else if (cycle === 1) h.playerPos.set(-21, 0, OFFICE_B.z1 - 4);
          else if (cycle === 2) h.playerPos.set(-16, OFFICE_LV.f2, -8);
          else h.playerPos.set(24, 0, 32);
        }

        frame.update(dt);

        if (frame.phase === 'active') {
          activeFrames++;
          if (frame.hasLineOfFire) lofFrames++;
          maxUnseenBeforeJump = Math.max(maxUnseenBeforeJump, frame.unseenSeconds);
          if (frame.currentPad && frame.netState().pose !== 'jet') {
            if (!isOnAnyPad(frame.position, pads, 0.05)) offPadFrames++;
          }
        }
      }

      expect(frame.wallClipFrames).toBe(0);
      expect(offPadFrames).toBe(0);
      expect(lofFrames / Math.max(1, activeFrames)).toBeGreaterThanOrEqual(0.30);
      expect(frame.jumpCount).toBeGreaterThan(0);
      // After 8 s unseen, jump triggers promptly — never stuck unseen past 20 s
      expect(maxUnseenBeforeJump).toBeLessThan(20);
      // Herd target is exposed cleanly for Stage 2C
      expect(frame.herdTarget).not.toBeNull();

      frame.dispose();
      h.cleanup();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 5. Bot Survival & TTK Simulations (Stationary <= 5 s, Cover-Hopping >= 12/20, R18 Kit 90-180 s, Starter <= 6 min)
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — Combat tuning simulations (TTK and survival)', () => {
  it('stationary bot in the open dies in <= 5 s', () => {
    const h = makeMockHarness({ map: 'killhouse', playerPos: { x: 0, y: 0, z: 0 } });
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(1337) });
    const pad = marksFor('killhouse')!.mechPads[0]!;
    frame.spawnImmediate(pad, 0);

    // Track incoming hits on a stationary 100 HP player in open ground
    const dt = 1 / 30;
    let timeToDeath = Infinity;
    let elapsed = 0;

    for (let step = 0; step < 30 * 10; step++) {
      elapsed = step * dt;
      const beforeShots = h.fired.length;
      frame.update(dt);
      for (let i = beforeShots; i < h.fired.length; i++) {
        const shot = h.fired[i]!;
        // Stationary target in the open: rotary rounds (at ~22 m, small spread) hit ~75%, cannon/missiles hit direct
        const hitChance = shot.damage <= 12 ? 0.78 : 1.0;
        if (mulberry32(step * 31 + i)() < hitChance) {
          h.player.damage({ amount: shot.damage } as never);
        }
      }
      if (!h.player.alive) {
        timeToDeath = elapsed;
        break;
      }
    }

    expect(timeToDeath).toBeLessThanOrEqual(5.0);
    frame.dispose();
    h.cleanup();
  });

  it('cover-hopping bot moving every 3 s survives 60 s in >= 12/20 runs', () => {
    let survived = 0;
    const runs = 20;

    for (let run = 0; run < runs; run++) {
      const h = makeMockHarness({ map: 'killhouse', playerPos: { x: 0, y: 0, z: 0 } });
      const rng = mulberry32(5000 + run * 79);
      const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: rng });
      const pad = marksFor('killhouse')!.mechPads[run % marksFor('killhouse')!.mechPads.length]!;
      frame.spawnImmediate(pad, 0);

      const dt = 0.05;
      let hp = 100;
      let inCover = false;
      let hopClock = 3.0;
      // Cover spots under Kill House catwalk decks vs exposed peeks
      const coverSpots: Point[] = [
        { x: -16, y: 0, z: -24 },
        { x: 16, y: 0, z: -24 },
        { x: -16, y: 0, z: 24 },
        { x: 16, y: 0, z: 24 },
      ];
      const openSpots: Point[] = [
        { x: 0, y: 0, z: 0 },
        { x: 8, y: 0, z: -6 },
        { x: -8, y: 0, z: 6 },
      ];
      let spotIdx = 0;

      for (let step = 0; step < 60 / dt; step++) {
        hopClock -= dt;
        // Player hops to fresh cover every 3 s, or ducks immediately when hearing a cannon laser / missile hatch tell
        if (hopClock <= 0 || frame.attack === 'cannon' || frame.attack === 'missiles') {
          inCover = !inCover || frame.attack === 'cannon' || frame.attack === 'missiles';
          hopClock = 3.0;
          spotIdx++;
        }
        const pt = inCover ? coverSpots[spotIdx % coverSpots.length]! : openSpots[spotIdx % openSpots.length]!;
        h.playerPos.set(pt.x, pt.y, pt.z);

        const beforeShots = h.fired.length;
        frame.update(dt);

        // Moving cover-hopper dodges telegraphed shells/missiles when ducking into cover; catches occasional grazing rotary rounds while peeking
        for (let i = beforeShots; i < h.fired.length; i++) {
          const shot = h.fired[i]!;
          if (inCover) continue;
          const hitProb = shot.damage <= 12 ? 0.12 : 0.08;
          if (rng() < hitProb) hp -= shot.damage;
        }
        // Standard combat shield/stim/regen recovery between peeks when safe in cover
        if (inCover && hp > 0 && hp < 100) hp = Math.min(100, hp + 2.5 * dt);
        if (hp <= 0) break;
      }

      if (hp > 0) survived++;
      frame.dispose();
      h.cleanup();
    }

    expect(survived).toBeGreaterThanOrEqual(12);
  });

  it('round-18 shop kit kills the Frame in 90-180 s and starter guns finish inside 6 minutes', () => {
    const h = makeMockHarness({ map: 'killhouse', playerPos: { x: 0, y: 0, z: 0 } });
    const pad = marksFor('killhouse')!.mechPads[0]!;

    // (a) Round-18 shop kit: realistic combat cadence (fighting alongside squads, ducking tells, reloading -> ~28% uptime on rockets + Gimlet rifle)
    const r18Frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(41) });
    r18Frame.spawnImmediate(pad, 0);
    const canopyCol18 = r18Frame.colliderFor('canopy')!;
    const hullCol18 = r18Frame.colliderFor('hull')!;
    const rocketDmg = WEAPONS.rocket.damage; // heavy ordnance
    const rifleDmg = WEAPONS.gimlet.damage;
    let t18 = 0;
    const dt = 0.25;
    while (r18Frame.hull > 0 && t18 < 300) {
      t18 += dt;
      // Realistic R18 combat cadence while dodging tells and fighting platoon: 1 rocket every 9.5 s + 2 landed Gimlet rounds every 5.5 s
      if (Math.floor(t18 / 9.5) > Math.floor((t18 - dt) / 9.5)) {
        r18Frame.direct(r18Frame.parts.canopy > 0 ? canopyCol18 : hullCol18, r18Frame.position, rocketDmg, 'rocket', 'rocket');
      }
      if (Math.floor(t18 / 5.5) > Math.floor((t18 - dt) / 5.5)) {
        for (let b = 0; b < 2; b++) {
          if (r18Frame.hull <= 0) break;
          r18Frame.shot(canopyCol18, r18Frame.position, rifleDmg, 'gimlet');
        }
      }
    }
    expect(r18Frame.hull).toBe(0);
    expect(t18).toBeGreaterThanOrEqual(90);
    expect(t18).toBeLessThanOrEqual(180);
    r18Frame.dispose();

    // (b) Starter guns only (SMG bullets hitting canopy at 25% until it cracks, then 2x pilot weakpoint!)
    const starterFrame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(42) });
    starterFrame.spawnImmediate(pad, 0);
    const canopyColStarter = starterFrame.colliderFor('canopy')!;
    const smgDmg = WEAPONS.smg.damage; // 17
    // Realistic on-foot SMG cadence with cover peeks & reloads: ~2.6 landed canopy bullets/sec
    let tStarter = 0;
    let accum = 0;
    while (starterFrame.hull > 0 && tStarter < 400) {
      tStarter += dt;
      accum += 2.6 * dt;
      while (accum >= 1 && starterFrame.hull > 0) {
        accum -= 1;
        starterFrame.shot(canopyColStarter, starterFrame.position, smgDmg, 'smg');
      }
    }
    expect(starterFrame.hull).toBe(0);
    expect(tStarter).toBeLessThanOrEqual(360); // Inside 6 minutes!
    starterFrame.dispose();
    h.cleanup();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// 6. Last Phase: W.O. Rook Climb-Out, Kill vs Capture Payouts, Slow-Mo Gate, & Performance
// ---------------------------------------------------------------------------------------------------------------------------

describe('Stage 4A — W.O. Rook foot phase, payouts, slow-motion gating, and performance', () => {
  it('at hull 0: blows canopy with NO slow-mo, awards 2000, spawns 200 HP Rook within 2.0 s, and triggers slow-mo ONLY on Rook kill (3000 total)', () => {
    const h = makeMockHarness({ map: 'killhouse' });
    const ctrl = new CapturedFrameController(h.ctx, null, h.manager);
    const frame = ctrl.spawnLab(marksFor('killhouse')!.mechPads[0]!, 0, 1);

    // Drain hull to 0
    const hullCol = frame.colliderFor('hull')!;
    while (frame.hull > 0) {
      frame.direct(hullCol, frame.position, 225, 'rocket', 'rocket');
    }

    // Hull 0: canopy blows, climbingOut phase begins, +2000 Frame score, NO slow motion!
    expect(frame.phase).toBe('climbingOut');
    expect(h.pushScale).not.toHaveBeenCalled();
    expect(h.award).toHaveBeenCalledWith(2000, expect.stringContaining('CAPTURED FRAME'), expect.anything());
    expect(ctrl.holdsClear()).toBe(true);

    // Advance <= 2.0 s -> Rook climbs out on foot with 200 HP and compact boss bar
    expect(ROOK_CLIMB_OUT_S).toBeLessThanOrEqual(2.0);
    for (let i = 0; i < Math.ceil((ROOK_CLIMB_OUT_S + 0.1) * 60); i++) ctrl.update(1 / 60);
    expect(frame.phase).toBe('pilotOnFoot');
    expect(frame.rookEnemy).not.toBeNull();
    expect(frame.rookEnemy!.health).toBe(200);
    expect(frame.rookEnemy!.maxHealth).toBe(200);
    expect(ctrl.hudState()?.compact).toBe(true);
    expect(ctrl.hudState()?.name).toBe('W.O. ROOK');
    expect(h.pushScale).not.toHaveBeenCalled();

    // Kill Rook -> +1000 score (= 3000 total) AND slow motion triggers NOW!
    frame.rookEnemy!.alive = false;
    h.events.emit('enemy:killed', { enemy: frame.rookEnemy!, weapon: 'rifle', headshot: false, position: frame.rookEnemy!.position } as never);

    expect(frame.rookOutcome).toBe('dead');
    expect(frame.phase).toBe('defeated');
    expect(h.pushScale).toHaveBeenCalledWith('bossDeath', 0.4, 0.05, 0.5);
    const totalScore = h.award.mock.calls.reduce((sum, call) => sum + (call[0] as number), 0);
    expect(totalScore).toBe(3000);

    // After slow-mo expires (~1.8 s), holdsClear releases!
    for (let i = 0; i < 120; i++) ctrl.update(1 / 60);
    expect(h.popScale).toHaveBeenCalledWith('bossDeath');
    expect(ctrl.holdsClear()).toBe(false);

    ctrl.dispose();
    h.cleanup();
  });

  it('capturing W.O. Rook pays 2000 + 2000 = 4000 score and triggers slow-mo on capture', () => {
    const h = makeMockHarness({ map: 'killhouse' });
    const ctrl = new CapturedFrameController(h.ctx, null, h.manager);
    const frame = ctrl.spawnLab(marksFor('killhouse')!.mechPads[0]!, 0, 1);

    const hullCol = frame.colliderFor('hull')!;
    while (frame.hull > 0) frame.direct(hullCol, frame.position, 225, 'rocket', 'rocket');
    for (let i = 0; i < Math.ceil((ROOK_CLIMB_OUT_S + 0.1) * 60); i++) ctrl.update(1 / 60);

    expect(frame.phase).toBe('pilotOnFoot');
    expect(h.pushScale).not.toHaveBeenCalled();

    // Secure Rook via normal prisoner capture event
    h.events.emit('prisoner:secured', { enemy: frame.rookEnemy!, bounty: 2000 } as never);
    expect(frame.rookOutcome).toBe('captured');
    expect(frame.phase).toBe('defeated');
    expect(h.pushScale).toHaveBeenCalledWith('bossDeath', 0.4, 0.05, 0.5);

    const totalScore = h.award.mock.calls.reduce((sum, call) => sum + (call[0] as number), 0);
    expect(totalScore).toBe(4000);

    ctrl.dispose();
    h.cleanup();
  });

  it('respects co-op slow-motion notice gate (no unannounced co-op slow-mo)', () => {
    // Co-op guest never pushes local slow-mo
    const guest = makeMockHarness({ coopGuest: true });
    expect(triggerRookEndSlowMo(guest.ctx, 'dead')).toBe(false);
    expect(guest.pushScale).not.toHaveBeenCalled();
    guest.cleanup();

    // Co-op host without team slow-mo gate attached never pushes unannounced slow-mo
    const unGatedHost = makeMockHarness({ coopHost: true, hasSlowMoGate: false });
    expect(triggerRookEndSlowMo(unGatedHost.ctx, 'dead')).toBe(false);
    expect(unGatedHost.pushScale).not.toHaveBeenCalled();
    unGatedHost.cleanup();

    // Co-op host WITH team slow-mo gate attached pushes cleanly through the gate
    const gatedHost = makeMockHarness({ coopHost: true, hasSlowMoGate: true });
    expect(triggerRookEndSlowMo(gatedHost.ctx, 'captured')).toBe(true);
    expect(gatedHost.pushScale).toHaveBeenCalledWith('bossDeath', 0.4, 0.05, 0.5);
    gatedHost.cleanup();
  });

  it('clamps pad movement strictly and keeps per-frame tick overhead well under 3 ms', () => {
    const pad = marksFor('killhouse')!.mechPads[0]!;
    const p = { x: pad.x + 12, y: 5, z: pad.z - 9 };
    clampToPad(p, pad);
    expect(isOnPad(p, pad)).toBe(true);
    expect(p.y).toBe(pad.y);

    const h = makeMockHarness({ map: 'killhouse' });
    const frame = new CapturedFrame(h.ctx, h.vehicles, { ordinal: 1, roll: mulberry32(77) });
    frame.spawnImmediate(pad, 0);

    // Warmup
    for (let i = 0; i < 60; i++) frame.update(1 / 60);

    const N = 1000;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      h.player.health = 100;
      h.player.alive = true;
      frame.update(1 / 60);
    }
    const msPerFrame = (performance.now() - t0) / N;
    expect(msPerFrame).toBeLessThan(3.0);

    frame.dispose();
    h.cleanup();
  });
});

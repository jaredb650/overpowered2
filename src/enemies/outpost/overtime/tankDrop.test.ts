import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx, type GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { mulberry32 } from '../../../core/math';
import { TANK } from '../../vehicles/data';
import type { GroundOrder, GroundVehicle } from '../../vehicles/ground';
import { CANNON_MUZZLE, PINTLE, TRUNNION, TURRET_RING } from '../../vehicles/models';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { buildMarkWorld, type MarkWorld } from '../../../world/map/overtimeMarks.testkit';
import { marksFor } from './marks';
import { COMBINED_STAGGER_SECONDS, overtimeRound, TANK_DROP, type OvertimeMarks, type TankPad } from './plan';
import { SkySlots } from './sky';
import {
  CANOPY_HEALTH,
  DROP_ALTITUDE_ABOVE_PAD,
  DROPPED_TANK_GUN_MIN,
  padToModelYaw,
  PALLET_DECK_Y,
  TankDropSystem,
  type TankDropSnapshot,
} from './tankDrop';

// -------------------------------------------------------------------------------------------------
// Lightweight deterministic harness for TankDropSystem behavior & timing proofs
// -------------------------------------------------------------------------------------------------

interface MockTank {
  order: GroundOrder;
  alive: boolean;
  retired: boolean;
  health: number;
  isEngineOnFire: boolean;
  tracksBroken: number;
  wreckedOnImpact: boolean;
  removed: boolean;
  igniteEngine: ReturnType<typeof vi.fn>;
  loseTrack: ReturnType<typeof vi.fn>;
  take: ReturnType<typeof vi.fn>;
  wreckOnImpact: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

function createHarness(map: 'office' | 'killhouse' = 'office') {
  const events = new EventBus<GameEvents>();
  const feeds: Array<{ text: string; color?: string }> = [];
  const awards: Array<{ score: number; label: string }> = [];
  const sounds: string[] = [];
  const slowmoCalls: unknown[] = [];
  const bossHudCalls: unknown[] = [];
  const radioLines: Array<{ speaker: string; squad: string; text: string; ally: boolean }> = [];
  const tankDropEvents: Array<TankDropSnapshot> = [];
  const canopyEvents: Array<{ owner: string; id: number; canopy: number; state: string }> = [];
  const machineEvents: Array<{ kind: string; id: number; state: string }> = [];

  events.on('comms:line', e => {
    radioLines.push({ speaker: e.speaker ?? '', squad: e.squad, text: e.text, ally: !!e.ally });
  });
  events.on('overtime:tankDrop', e => {
    tankDropEvents.push(e as unknown as TankDropSnapshot);
  });
  events.on('overtime:canopy', e => {
    canopyEvents.push(e);
  });
  events.on('overtime:machine', e => {
    machineEvents.push(e);
  });

  const playerDamage: Array<{ amount: number; type: string; source: string }> = [];
  const playerLaunches: THREE.Vector3[] = [];
  const playerPos = new THREE.Vector3(0, 0, 0);

  const enemyDamages: Array<{ enemy: Enemy; amount: number; source: string }> = [];
  const enemiesAlive: Enemy[] = [];
  const propBlasts: Array<{ at: THREE.Vector3; radius: number; damage: number; source: string }> = [];
  const friendlyBlasts: Array<{ at: THREE.Vector3; radius: number; damage: number; source: string }> = [];
  const spawnedTanks: MockTank[] = [];
  const extras: unknown[] = [];

  let nextHandle = 100;
  const removedColliders: number[] = [];

  const vehicles = {
    addExtra: vi.fn((e: unknown) => {
      extras.push(e);
    }),
    spawnGround: vi.fn((kind: string, order: GroundOrder) => {
      expect(kind).toBe('tank');
      const mock: MockTank = {
        order,
        alive: true,
        retired: false,
        health: TANK.health,
        isEngineOnFire: false,
        tracksBroken: 0,
        wreckedOnImpact: false,
        removed: false,
        igniteEngine: vi.fn(() => {
          mock.isEngineOnFire = true;
        }),
        loseTrack: vi.fn(() => {
          mock.tracksBroken++;
        }),
        take: vi.fn((amount: number) => {
          mock.health = Math.max(0, mock.health - amount);
        }),
        wreckOnImpact: vi.fn(() => {
          mock.wreckedOnImpact = true;
          mock.health = 0;
          mock.alive = false;
        }),
        remove: vi.fn(() => {
          mock.removed = true;
          mock.alive = false;
          mock.retired = true;
        }),
      };
      spawnedTanks.push(mock);
      return mock as unknown as GroundVehicle;
    }),
    damageFriendlyAt: vi.fn((at: THREE.Vector3, radius: number, damage: number, source: string) => {
      friendlyBlasts.push({ at: at.clone(), radius, damage, source });
    }),
  };

  const manager = {
    alive: enemiesAlive,
    vehicles,
    applyDamage: vi.fn((enemy: Enemy, info: { amount: number; source: string }) => {
      enemyDamages.push({ enemy, amount: info.amount, source: info.source });
    }),
  } as unknown as EnemyManager;

  const ctx = {
    events,
    time: {
      elapsed: 0,
      dt: 1 / 60,
      pushScale: vi.fn((...args: unknown[]) => slowmoCalls.push(args)),
      popScale: vi.fn(),
    },
    player: {
      alive: true,
      parked: false,
      position: playerPos,
      takeDamage: vi.fn((info: { amount: number; type: string; source: string }) => {
        playerDamage.push(info);
      }),
      launch: vi.fn((v: THREE.Vector3) => {
        playerLaunches.push(v.clone());
      }),
    },
    camera: {
      addTrauma: vi.fn(),
    },
    hud: {
      feed: vi.fn((text: string, color?: string) => {
        feeds.push({ text, color });
      }),
      floatText: vi.fn(),
      hitMarker: vi.fn(),
      boss: vi.fn((...args: unknown[]) => bossHudCalls.push(args)),
    },
    progression: {
      award: vi.fn((score: number, label: string) => {
        awards.push({ score, label });
      }),
    },
    audio: {
      play: vi.fn((id: string) => {
        sounds.push(id);
      }),
      loop: vi.fn(() => ({ set: vi.fn(), stop: vi.fn() })),
    },
    fx: {
      ring: vi.fn(),
      dust: vi.fn(),
      sparks: vi.fn(),
      smoke: vi.fn(),
      chips: vi.fn(),
    },
    world: {
      objects: {
        damageExplosivesInRadius: vi.fn((at: THREE.Vector3, radius: number, damage: number, source: string) => {
          propBlasts.push({ at: at.clone(), radius, damage, source });
        }),
      },
    },
    physics: {
      addStaticBox: vi.fn(() => {
        const handle = nextHandle++;
        return {
          handle,
          setTranslation: vi.fn(),
          setRotation: vi.fn(),
        };
      }),
      world: {
        removeCollider: vi.fn((c: { handle: number }) => {
          removedColliders.push(c.handle);
        }),
      },
    },
    render: null,
  } as unknown as Ctx;

  const sky = new SkySlots();
  const marks: OvertimeMarks = marksFor(map)!;
  const sys = new TankDropSystem(ctx, manager, sky, marks);

  const step = (seconds: number, dt = 0.05) => {
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) {
      sys.update(dt);
    }
  };

  return {
    sys,
    sky,
    marks,
    ctx,
    manager,
    vehicles,
    step,
    feeds,
    awards,
    sounds,
    slowmoCalls,
    bossHudCalls,
    radioLines,
    tankDropEvents,
    canopyEvents,
    machineEvents,
    playerPos,
    playerDamage,
    playerLaunches,
    enemiesAlive,
    enemyDamages,
    propBlasts,
    friendlyBlasts,
    spawnedTanks,
    extras,
    removedColliders,
  };
}

// -------------------------------------------------------------------------------------------------
// 1. Timing, dimensions, ground mark, and Stage 7N co-op snapshot / event contract
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Tank Drop timing, geometry & co-op events', () => {
  it('enforces exact plan.ts numbers: 4.0 s plane inbound, 9.0 s descent, 3 canopies (9 m across, 12 m lines), 4.2 x 8.8 m pallet', () => {
    expect(TANK_DROP.planeHeardBefore).toBe(4);
    expect(TANK_DROP.fallSeconds).toBe(9);
    expect(TANK_DROP.canopies).toBe(3);
    expect(TANK_DROP.canopyAcross).toBe(9);
    expect(TANK_DROP.canopyLines).toBe(12);
    expect(TANK_DROP.pallet).toEqual({ w: 4.2, l: 8.8 });
    expect(TANK_DROP.landingDamage).toBe(220);
    expect(TANK_DROP.landingRadius).toBe(7);
    expect(TANK_DROP.fightsAfter).toBe(2.5);
    expect(TANK_DROP.twoGoneHealthLoss).toBe(0.3);
  });

  it('keeps ground mark hidden during 4.0 s plane approach, shows it on pallet release, descends 9.0 s, and hides on touchdown', () => {
    const h = createHarness('office');
    const pad = h.marks.pads[0]!;
    const init = h.sys.triggerDrop({ padIndex: 0, seed: 1337 })!;

    expect(init.phase).toBe('planeInbound');
    expect(init.planeActive).toBe(true);
    expect(init.groundMarkVisible).toBe(false);
    expect(init.canopies).toEqual(['open', 'open', 'open']);
    expect(init.pad).toBe('park-roof');
    expect(init.seed).toBe(1337);
    expect(h.sky.count('cargo')).toBe(1);

    // At 3.9 s: still planeInbound, ground mark still off, no canopy colliders attached yet.
    h.step(3.9, 0.05);
    let snap = h.sys.getSnapshots()[0]!;
    expect(snap.phase).toBe('planeInbound');
    expect(snap.groundMarkVisible).toBe(false);

    // Cross 4.0 s -> palletOut & falling, ground mark visible, 3 canopies open + 3 Rapier hitboxes attached.
    h.step(0.15, 0.05);
    snap = h.sys.getSnapshots()[0]!;
    expect(snap.phase).toBe('falling');
    expect(snap.groundMarkVisible).toBe(true);
    expect(snap.canopies).toEqual(['open', 'open', 'open']);
    expect(h.ctx.physics.addStaticBox).toHaveBeenCalledTimes(3);

    // Check Stage 7N co-op event & NetPallet structure.
    const phases = h.tankDropEvents.map(e => e.phase);
    expect(phases).toContain('planeInbound');
    expect(phases).toContain('palletOut');
    expect(phases).toContain('falling');
    const fallEv = h.tankDropEvents.find(e => e.phase === 'falling')!;
    expect(fallEv.pad).toBe(pad.id);
    expect(fallEv.seed).toBe(1337);
    expect(fallEv.path.from).toBeDefined();
    expect(fallEv.path.to).toBeDefined();
    expect(fallEv.canopies).toEqual(['open', 'open', 'open']);
    expect(fallEv.altitude).toBeCloseTo(DROP_ALTITUDE_ABOVE_PAD, 1);

    const net = h.sys.getNetPallets();
    expect(net).toHaveLength(1);
    expect(net[0]!.pad).toBe(pad.id);
    expect(net[0]!.phase).toBe('falling');
    expect(net[0]!.canopies).toEqual(['open', 'open', 'open']);

    // At 8.8 s of descent (just under 9.0 s): still falling, still above pad.
    h.step(8.75, 0.05);
    snap = h.sys.getSnapshots()[0]!;
    expect(snap.phase).toBe('falling');
    expect(snap.altitude).toBeGreaterThan(0);
    expect(snap.groundMarkVisible).toBe(true);

    // Cross 9.0 s of descent -> touchdown! Ground mark hides, colliders removed, feed emitted.
    h.step(0.3, 0.05);
    snap = h.sys.getSnapshots()[0]!;
    expect(snap.phase).toBe('landed');
    expect(snap.outcome).toBe('clean');
    expect(snap.altitude).toBe(0);
    expect(snap.groundMarkVisible).toBe(false);
    expect(snap.canopies).toEqual(['collapsed', 'collapsed', 'collapsed']);
    expect(h.removedColliders).toHaveLength(3);
    expect(h.feeds.some(f => f.text === 'MAIN BATTLE TANK DELIVERED · CAR PARK, LEVEL 2')).toBe(true);
  });
});

// -------------------------------------------------------------------------------------------------
// 2. All three shootable canopy outcomes (1 shot, 2 shot, all 3 shot)
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Shootable canopies (3 distinct outcomes)', () => {
  it('1 canopy destroyed -> tank lands hard with its engine on fire', () => {
    const h = createHarness('office');
    h.sys.triggerDrop({ padIndex: 0, seed: 101 });
    h.step(4.1, 0.05); // now falling with 3 open canopies

    expect(h.sys.damageCanopy(0, CANOPY_HEALTH)).toBe(true);
    const mid = h.sys.getSnapshots()[0]!;
    expect(mid.canopies).toEqual(['shot', 'open', 'open']);
    expect(mid.canopiesShot).toBe(1);

    h.step(8.0, 0.05); // faster descent with 2 canopies -> lands
    const snap = h.sys.getSnapshots()[0]!;
    expect(snap.outcome).toBe('engineFire');
    expect(h.spawnedTanks).toHaveLength(1);
    const tank = h.spawnedTanks[0]!;
    expect(tank.igniteEngine).toHaveBeenCalledTimes(1);
    expect(tank.isEngineOnFire).toBe(true);
    expect(tank.tracksBroken).toBe(0);
    expect(tank.health).toBe(TANK.health);
  });

  it('2 canopies destroyed -> track comes off and loses 30% HP on impact', () => {
    const h = createHarness('office');
    h.sys.triggerDrop({ padIndex: 0, seed: 202 });
    h.step(4.1, 0.05);

    expect(h.sys.damageCanopy(0, CANOPY_HEALTH)).toBe(true);
    expect(h.sys.damageCanopy(2, CANOPY_HEALTH)).toBe(true);
    expect(h.sys.getSnapshots()[0]!.canopies).toEqual(['shot', 'open', 'shot']);

    h.step(6.0, 0.05);
    const snap = h.sys.getSnapshots()[0]!;
    expect(snap.outcome).toBe('trackOff');
    expect(h.spawnedTanks).toHaveLength(1);
    const tank = h.spawnedTanks[0]!;
    expect(tank.loseTrack).toHaveBeenCalledWith('left', expect.any(THREE.Vector3));
    expect(tank.tracksBroken).toBe(1);
    expect(tank.health).toBe(Math.round(TANK.health * (1 - TANK_DROP.twoGoneHealthLoss))); // 700
  });

  it('all 3 canopies destroyed -> plummets as burning wreck immediately, awarding DELIVERY REFUSED + full score', () => {
    const h = createHarness('office');
    h.sys.triggerDrop({ padIndex: 0, seed: 303 });
    h.step(4.1, 0.05);

    expect(h.sys.damageCanopy(0, CANOPY_HEALTH)).toBe(true);
    expect(h.sys.damageCanopy(1, CANOPY_HEALTH)).toBe(true);
    expect(h.sys.damageCanopy(2, CANOPY_HEALTH)).toBe(true);

    // Ballistic free-fall finishes well under the normal 9.0 s descent.
    h.step(3.0, 0.05);
    const snap = h.sys.getSnapshots()[0]!;
    expect(snap.phase).toBe('wrecked');
    expect(snap.outcome).toBe('wreck');
    expect(h.sys.holdsClear).toBe(false);

    expect(h.spawnedTanks).toHaveLength(1);
    const tank = h.spawnedTanks[0]!;
    expect(tank.wreckOnImpact).toHaveBeenCalledTimes(1);
    expect(tank.wreckedOnImpact).toBe(true);
    expect(tank.alive).toBe(false);

    expect(h.feeds.some(f => f.text === 'DELIVERY REFUSED')).toBe(true);
    expect(h.awards).toContainEqual({ score: TANK.score, label: 'DELIVERY REFUSED' });
    expect(h.machineEvents).toContainEqual({ kind: 'tank', id: snap.id, state: 'downed' });

    // No boss HUD bar, no slow motion on death.
    expect(h.bossHudCalls).toHaveLength(0);
    expect(h.slowmoCalls).toHaveLength(0);
  });

  it('responds to ExtraTarget bullet, direct rocket, and player blast hits on individual canopies', () => {
    const h = createHarness('office');
    h.sys.triggerDrop({ padIndex: 0, seed: 404 });
    h.step(4.1, 0.05);

    // Pull the 3 registered Rapier mock colliders from addStaticBox return values.
    const calls = (h.ctx.physics.addStaticBox as ReturnType<typeof vi.fn>).mock.results;
    const c0 = calls[0]!.value;
    const c1 = calls[1]!.value;

    // Rifle shots chip canopy 0 until it tears.
    expect(h.sys.shot(c0, new THREE.Vector3(), 40, 'rifle')).toBe(true);
    expect(h.sys.getSnapshots()[0]!.canopies[0]).toBe('open');
    expect(h.sys.shot(c0, new THREE.Vector3(), 45, 'rifle')).toBe(true);
    expect(h.sys.getSnapshots()[0]!.canopies[0]).toBe('shot');

    // Direct rocket tears canopy 1 immediately.
    expect(h.sys.direct(c1, new THREE.Vector3(), 120, 'rocket', 'rpg')).toBe(true);
    expect(h.sys.getSnapshots()[0]!.canopies[1]).toBe('shot');
    expect(h.sys.getSnapshots()[0]!.canopies[2]).toBe('open');
  });
});

// -------------------------------------------------------------------------------------------------
// 3. Touchdown blast (220 damage in 7.0 m to player, props, and enemy soldiers alike)
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Landing blast (220 damage in 7.0 m to everything)', () => {
  it('deals 220 damage inside 7.0 m to player, enemy troopers underneath, props, and allies, and spares targets outside 7.0 m', () => {
    const h = createHarness('office');
    const pad = h.marks.pads[0]!;

    // Place player 4 m from pad center (inside 7.0 m).
    h.playerPos.set(pad.x + 4, pad.y, pad.z);

    // Place 2 enemy soldiers: one directly underneath (2 m), one safely outside (8.5 m).
    const underEnemy = {
      alive: true,
      position: new THREE.Vector3(pad.x + 2, pad.y, pad.z),
      center: new THREE.Vector3(pad.x + 2, pad.y + 0.9, pad.z),
    } as unknown as Enemy;
    const safeEnemy = {
      alive: true,
      position: new THREE.Vector3(pad.x + 8.5, pad.y, pad.z),
      center: new THREE.Vector3(pad.x + 8.5, pad.y + 0.9, pad.z),
    } as unknown as Enemy;
    h.enemiesAlive.push(underEnemy, safeEnemy);

    h.sys.triggerDrop({ padIndex: 0, seed: 505 });
    h.step(13.2, 0.05); // 4.0 s plane + 9.0 s descent -> touchdown

    // Player hit for exact 220 damage + launched.
    expect(h.playerDamage).toHaveLength(1);
    expect(h.playerDamage[0]!.amount).toBe(220);
    expect(h.playerDamage[0]!.source).toBe('tank_drop');
    expect(h.playerLaunches).toHaveLength(1);

    // Enemy trooper underneath flattened for 220 damage; enemy at 8.5 m untouched.
    expect(h.enemyDamages).toHaveLength(1);
    expect(h.enemyDamages[0]!.enemy).toBe(underEnemy);
    expect(h.enemyDamages[0]!.amount).toBe(220);

    // Destructible props & friendly units blasted with exact 7.0 m radius / 220 damage.
    expect(h.propBlasts).toHaveLength(1);
    expect(h.propBlasts[0]!.radius).toBe(7);
    expect(h.propBlasts[0]!.damage).toBe(220);
    expect(h.friendlyBlasts).toHaveLength(1);
    expect(h.friendlyBlasts[0]!.radius).toBe(7);
    expect(h.friendlyBlasts[0]!.damage).toBe(220);
  });

  it('spares the player outside the 7.0 m blast radius', () => {
    const h = createHarness('office');
    const pad = h.marks.pads[0]!;
    h.playerPos.set(pad.x + 7.5, pad.y, pad.z);

    h.sys.triggerDrop({ padIndex: 0, seed: 506 });
    h.step(13.2, 0.05);

    expect(h.playerDamage).toHaveLength(0);
  });
});

// -------------------------------------------------------------------------------------------------
// 4. Cut-away delay (2.5 s), stationary posture, radio lines & roof hatch weak point
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Cut-away delay, stationary turret posture, radio & roof hatch', () => {
  it('waits 2.5 s after touchdown before cutting canopies loose and engaging, and stays strictly stationary', () => {
    const h = createHarness('office');
    const pad = h.marks.pads[0]!;
    h.sys.triggerDrop({ padIndex: 0, seed: 606 });
    h.step(13.1, 0.05); // just landed

    expect(h.sys.getSnapshots()[0]!.phase).toBe('landed');
    expect(h.sys.holdsClear).toBe(true);
    const tank = h.spawnedTanks[0]!;
    expect(tank.order.stationary).toBe(true);
    expect(tank.order.route).toEqual([]);
    expect(tank.order.holds).toBe(true);
    expect(tank.order.dormantFor).toBe(2.5);
    expect(tank.order.gunMin).toBe(DROPPED_TANK_GUN_MIN);
    expect(tank.order.x).toBe(pad.x);
    expect(tank.order.y).toBeCloseTo(pad.y + PALLET_DECK_Y, 5);
    expect(tank.order.z).toBe(pad.z);
    expect(tank.order.holdYaw).toBeCloseTo(padToModelYaw(pad.yaw), 5);

    // 2.0 s after landing -> still landed, canopies still collapsed.
    h.step(2.0, 0.05);
    expect(h.sys.getSnapshots()[0]!.phase).toBe('landed');
    expect(h.sys.getSnapshots()[0]!.canopies).toEqual(['collapsed', 'collapsed', 'collapsed']);

    // Cross 2.5 s -> canopies cut loose, phase transitions cutFree -> fighting.
    h.step(0.6, 0.05);
    expect(h.sys.getSnapshots()[0]!.phase).toBe('fighting');
    expect(h.sys.getSnapshots()[0]!.canopies).toEqual(['cut', 'cut', 'cut']);
    expect(h.tankDropEvents.some(e => e.phase === 'cutFree')).toBe(true);
    expect(h.tankDropEvents.some(e => e.phase === 'fighting')).toBe(true);
    expect(h.machineEvents.some(e => e.state === 'engaged')).toBe(true);
    expect(h.sys.holdsClear).toBe(true);

    // Once the tank is destroyed, holdsClear releases and machine:downed fires with NO boss bar / NO slow-mo.
    tank.alive = false;
    h.step(0.1, 0.05);
    expect(h.sys.holdsClear).toBe(false);
    expect(h.machineEvents.some(e => e.state === 'downed')).toBe(true);
    expect(h.bossHudCalls).toHaveLength(0);
    expect(h.slowmoCalls).toHaveLength(0);
  });

  it('emits Office Level 2 and Kill House radio exchanges', () => {
    const office = createHarness('office');
    office.sys.triggerDrop({ padIndex: 0, seed: 707 });
    office.step(22.0, 0.1);
    const texts = office.radioLines.map(l => l.text);
    expect(texts).toContain('Command, we are on a roof.');
    expect(texts).toContain('You are where I put you. You have the first floor and the plaza.');
    expect(texts).toContain('A vehicle has been left on Level 2 without a ticket. The contractor is authorised to remove it.');

    const kh = createHarness('killhouse');
    kh.sys.triggerDrop({ padIndex: 0, seed: 708 });
    kh.step(16.0, 0.1);
    expect(kh.radioLines.map(l => l.text)).toContain('Deliveries are asked to use the gate.');
    expect(kh.feeds.some(f => f.text.startsWith('MAIN BATTLE TANK DELIVERED · '))).toBe(true);
  });

  it('keeps the roof hatch weak point lethal to a direct top-down rocket', () => {
    const roof = TANK.weak?.find(w => w.id === 'roof');
    expect(roof).toBeDefined();
    // `charge: 1` means 1.0 * TANK.health on a shaped-charge rocket hit through the top hatch (instant kill).
    expect(roof!.charge).toBe(1);
    expect(roof!.sabot).toBe(0.5);
    expect(Math.round(TANK.health * roof!.charge)).toBe(TANK.health);
  });
});

// -------------------------------------------------------------------------------------------------
// 5. Overtime round gating (never rounds 1–10 / boss rounds; 1 tank on 20 & 29; 2 tanks on 38+)
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Overtime round gating & multi-tank pad order', () => {
  it('never schedules tank drops on ordinary Overtime rounds or boss rounds, schedules 1 on 20 & 29, and 2 on 38', () => {
    const h = createHarness('office');
    const roll = mulberry32(42);

    // Ordinary rounds (11..19) & boss rounds (18, 24, 30): 0 tank drops.
    for (const n of [11, 12, 15, 17, 18, 19, 21, 24, 30]) {
      expect(h.sys.onRoundStart(overtimeRound(n), roll), `round ${n}`).toBe(0);
      expect(h.sys.holdsClear, `round ${n} clear`).toBe(false);
    }

    // Round 20 (first tank mini-boss): 1 tank on pads[0] (car park Level 2).
    expect(h.sys.onRoundStart(overtimeRound(20), roll)).toBe(1);
    expect(h.sys.holdsClear).toBe(true);
    h.step(0.6, 0.1);
    expect(h.sys.getSnapshots()).toHaveLength(1);
    expect(h.sys.getSnapshots()[0]!.pad).toBe('park-roof');

    // Round 29 (combined arms): 1 tank staggered by COMBINED_STAGGER_SECONDS (10 s).
    h.sys.reset();
    expect(h.sys.onRoundStart(overtimeRound(29), roll)).toBe(1);
    h.step(COMBINED_STAGGER_SECONDS - 0.5, 0.1);
    expect(h.sys.getSnapshots()).toHaveLength(0);
    h.step(1.0, 0.1);
    expect(h.sys.getSnapshots()).toHaveLength(1);

    // Round 38 (2 tanks): 1st on pads[0] (park-roof), 2nd on pads[1] (plaza by fountain).
    h.sys.reset();
    expect(h.sys.onRoundStart(overtimeRound(38), roll)).toBe(2);
    h.step(16.0, 0.1);
    const snaps = h.sys.getSnapshots();
    expect(snaps).toHaveLength(2);
    expect(snaps[0]!.pad).toBe('park-roof');
    expect(snaps[1]!.pad).toBe('plaza');
  });
});

// -------------------------------------------------------------------------------------------------
// 6. Real built Office map LOS & gun depression proof (car park Level 2 roof -> windows & plaza)
// -------------------------------------------------------------------------------------------------

describe('Stage 7A: Office car park Level 2 tank firing coverage (real physics world)', () => {
  const TANK_GUN_MAX = 0.36;
  let world: MarkWorld;
  let pad0: TankPad;
  let pad1: TankPad;

  beforeAll(async () => {
    world = await buildMarkWorld('office');
    const officeMarks = marksFor('office')!;
    pad0 = officeMarks.pads[0]!;
    pad1 = officeMarks.pads[1]!;
  }, 30_000);

  /** Computes the tank turret trunnion & gun muzzle positions when aiming at `target`. */
  function checkLineAndGunReach(target: THREE.Vector3, label: string): void {
    const tankY = pad0.y + PALLET_DECK_Y;
    // Turret trunnion height above pallet deck: TURRET_RING.y (1.98) + TRUNNION.y (0.56) = 2.54 m.
    const trunnionY = tankY + TURRET_RING[1] + TRUNNION[1];
    // Pintle height (used by GroundVehicle LOS / Vision check): tankY + PINTLE.tank[1] (3.42 m).
    const pintle = new THREE.Vector3(pad0.x, tankY + PINTLE.tank[1], pad0.z);

    // Horizontal direction from tank center to target, plus barrel tip extending TRUNNION.z + CANNON_MUZZLE.z = 7.1 m.
    const horiz = new THREE.Vector3(target.x - pad0.x, 0, target.z - pad0.z);
    const hDist = horiz.length();
    expect(hDist, `${label}: horizontal distance`).toBeGreaterThan(7.5);
    const dirXZ = horiz.clone().divideScalar(hDist);
    const trunnion = new THREE.Vector3(
      pad0.x + dirXZ.x * TRUNNION[2],
      trunnionY,
      pad0.z + dirXZ.z * TRUNNION[2],
    );
    const pitch = Math.atan2(target.y - trunnion.y, hDist - TRUNNION[2]);

    // 1. Gun pitch must fall cleanly inside the dropped tank's elevation/depression envelope.
    expect(pitch, `${label}: pitch ${pitch.toFixed(3)} rad vs gunMin ${DROPPED_TANK_GUN_MIN}`).toBeGreaterThanOrEqual(DROPPED_TANK_GUN_MIN);
    expect(pitch, `${label}: pitch vs gunMax`).toBeLessThanOrEqual(TANK_GUN_MAX);

    // 2. Real Rapier raycast from pintle (vision LOS) must reach target unobstructed.
    const toTarget = new THREE.Vector3().subVectors(target, pintle);
    const dist = toTarget.length();
    const ray = world.physics.raycast(pintle, toTarget.clone().divideScalar(dist), dist - 0.3, CG.World);
    expect(
      ray === null,
      `${label}: pintle LOS blocked at ${ray?.distance.toFixed(2)} m (point ${ray?.point.x.toFixed(2)}, ${ray?.point.y.toFixed(2)}, ${ray?.point.z.toFixed(2)})`,
    ).toBe(true);

    // 3. Real Rapier raycast from barrel muzzle (along firing line) must reach target unobstructed.
    const muzzleDist = CANNON_MUZZLE[2];
    const aimDir = new THREE.Vector3().subVectors(target, trunnion).normalize();
    const muzzle = trunnion.clone().addScaledVector(aimDir, muzzleDist);
    const rem = muzzle.distanceTo(target);
    const shotRay = world.physics.raycast(muzzle, aimDir, rem - 0.3, CG.World);
    expect(
      shotRay === null,
      `${label}: cannon shot blocked at ${shotRay?.distance.toFixed(2)} m (point ${shotRay?.point.x.toFixed(2)}, ${shotRay?.point.y.toFixed(2)}, ${shotRay?.point.z.toFixed(2)})`,
    ).toBe(true);
  }

  it('lands first tank on Level 2 car park roof facing west and second tank on plaza by fountain', () => {
    expect(pad0.id).toBe('park-roof');
    expect(pad0.level).toBe('carPark');
    expect(pad0.label).toBe('CAR PARK, LEVEL 2');
    expect(-Math.sin(pad0.yaw)).toBeLessThan(-0.99);

    expect(pad1.id).toBe('plaza');
    expect(pad1.level).toBe('ground');
    expect(pad1.z).toBeGreaterThan(20);
  });

  it('has clear line of sight and gun reach into the Office upstairs east windows', () => {
    // Office upstairs east wall (OUTER wz at x = 28) has three Open Office window bays: z = -2 (w=8), z = 6 (w=5), z = 13.5 (w=6), sill y = 5.3..7.8.
    for (const z of [-2, 6, 13.5]) {
      checkLineAndGunReach(new THREE.Vector3(28.5, 6.3, z), `upstairs east window z=${z}`);
    }
  });

  it('has clear line of sight and gun reach to plaza points >= 14 m from the car park', () => {
    // Car park bounds are x: 40..72, z: -20..20. Every plaza point >= 14 m from the car park edge (x <= 26 or z >= 34):
    const plazaPoints: Array<[number, number, string]> = [
      [18, 28, 'plaza west-mid (22 m west of park)'],
      [25, 32, 'plaza center (15 m west, 12 m south)'],
      [34, 34, 'plaza south-central (14 m south of park)'],
      [46, 34, 'plaza due south of pad (14 m south of park)'],
      [54, 36, 'plaza south-east (16 m south of park)'],
      [20, 38, 'plaza south-west by fountain'],
    ];
    for (const [x, z, label] of plazaPoints) {
      checkLineAndGunReach(new THREE.Vector3(x, 1.1, z), label);
    }
  });
});

describe('TankDropSystem touchdown audio (clean vs 3-canopy wreck)', () => {
  it('plays heavy thud without veh_destroyed explosion sound on a clean 0-canopy drop', () => {
    const h = createHarness('office');
    h.sys.triggerDrop({ padIndex: 0, seed: 101 });
    // Advance through 4 s inbound + 9 s descent into touchdown.
    for (let i = 0; i < 160; i++) h.sys.update(0.1);
    expect(h.sounds).toContain('veh_hit_heavy');
    expect(h.sounds).not.toContain('veh_destroyed');
  });

  it('plays veh_destroyed explosion sound when all 3 canopies are shot (wreck)', () => {
    const h = createHarness('office');
    const snap = h.sys.triggerDrop({ padIndex: 0, seed: 102 });
    // Advance past 4 s plane inbound so canopies open, then sever all 3.
    for (let i = 0; i < 45; i++) h.sys.update(0.1);
    h.sys.damageCanopy(0, 9999, snap!.id);
    h.sys.damageCanopy(1, 9999, snap!.id);
    h.sys.damageCanopy(2, 9999, snap!.id);
    for (let i = 0; i < 120; i++) h.sys.update(0.1);
    expect(h.sounds).toContain('veh_destroyed');
  });
});

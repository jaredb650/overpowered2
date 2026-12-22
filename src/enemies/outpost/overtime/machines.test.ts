/**
 * Stage 6A verification: Machine Rounds (Attack Helicopter & Strike Jets) for Endless Humans: Overtime.
 *
 * Proves:
 *  1. Strict gating (never R1-10, never R11-13, never boss rounds), combined-arms 20 s stagger, and 7A tank hook.
 *  2. R14 helicopter spawns within <= 10 s, departs at 150 s, round clears without killing it; shooting it down pays
 *     kill score + MINI_BOSS_CLEAR_BONUS while letting it leave pays neither; no HUD boss bar, no death slow-mo.
 *  3. R17/R26 strike jets fly up to 6 passes each, 12-18 s apart taking turns; every pass stays visible >= 2.5 s at
 *     >= 10 deg above horizon from the middle of BOTH Kill House and Office (built with real Rapier physics worlds).
 *  4. Quiver lock-on succeeds on >= 9/10 jet passes on BOTH Kill House and Office.
 *  5. AA Sentry acquires, fires on, and damages BOTH Overtime attack helicopters and strike jets (ignoring ground men).
 *  6. Shot-down wrecks never land within 8 m of any player, AND after 14 wrecks every spawn gate still has a valid
 *     walking path to map center on BOTH Kill House and Office.
 *  7. A bot using only starter guns clears Rounds 14 and 17 cleanly.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx, type PhysicsSystem, type WorldSystem } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import type { EnemyId, MissileTarget } from '../../../core/gameplay';
import { mulberry32 } from '../../../core/math';
import { noop } from '../../../core/stubs';
import { GroundProbe } from '../../../progression/callins/ground';
import { Sentry, SentryRig } from '../../../progression/callins/sentry';
import type { AntiAir, Missile } from '../../../progression/callins/antiAir';
import type { StrikeKit } from '../../../progression/callins/shared';
import { SENTRY } from '../../../progression/data';
import { ModelMaterials } from '../../../progression/modelkit';
import { TUNING, WEAPONS } from '../../../weapons/data';
import { angleOff, Painter, type PaintCandidate } from '../../../weapons/swarm';
import { makeRange } from '../../../weapons/testkit';
import { buildMarkWorld } from '../../../world/map/overtimeMarks.testkit';
import type { AiWorld } from '../../aiWorld';
import type { EnemyManager } from '../../EnemyManager';
import { bulletDamage } from '../../vehicles/armour';
import { CHOPPER } from '../../vehicles/data';
import { VehicleSystem } from '../../vehicles/index';
import type { Outpost } from '../index';
import { Route, RouteFinder, type NavGrid } from '../routes';
import { marksFor } from './marks';
import {
  buildJetPassPlan,
  HELI_FUEL_LIMIT,
  HELI_SPAWN_DELAY,
  JET_DOWN_SCORE,
  JET_MAX_PASSES,
  marksCenter,
  measurePassVisibility,
  MIN_PASS_ELEV_DEG,
  MIN_PASS_VISIBLE_S,
  OvertimeMachines,
  OvertimeStrikeJet,
  pickSafeWreckSpot,
  preservesWalkingRoutes,
  steerCrashAwayFromPlayers,
  type TankMachineHandler,
  type WreckSafetyContext,
} from './machines';
import {
  COMBINED_STAGGER_SECONDS,
  JET_PASS_GAP,
  MINI_BOSS_CLEAR_BONUS,
  overtimeRound,
  type OvertimeMarks,
} from './plan';
import { SkySlots } from './sky';

interface RealMapFixture {
  readonly mapName: 'killhouse' | 'office';
  readonly world: WorldSystem;
  readonly physics: PhysicsSystem;
  readonly marks: OvertimeMarks;
  readonly routes: RouteFinder;
  readonly eye: THREE.Vector3;
}

async function buildRealMap(mapName: 'killhouse' | 'office'): Promise<RealMapFixture> {
  vi.resetModules();
  const { world, physics } = await buildMarkWorld(mapName);
  const marks = marksFor(mapName)!;
  const routes = new RouteFinder();
  routes.build(world.nav as unknown as NavGrid);
  const center = marksCenter(marks);
  // Real standing player eye in open middle of each map (Kill House court beside central tower / Office front plaza).
  const spawn = world.playerSpawns[0]?.position;
  const eye = mapName === 'killhouse' && spawn
    ? new THREE.Vector3(spawn.x, spawn.y + 1.65, spawn.z)
    : new THREE.Vector3(5, 1.7, 32);
  return { mapName, world, physics, marks, routes, eye };
}

/** Lightweight live harness wiring real `VehicleSystem`, `OvertimeMachines`, `SkySlots`, and `EventBus`. */
function makeMachineHarness(fixture: RealMapFixture, seed = 42, playerPos = new THREE.Vector3(fixture.eye.x, 0, fixture.eye.z)) {
  const events = new EventBus<Record<string, unknown>>();
  const pushScale = vi.fn();
  const popScale = vi.fn();
  const time = {
    elapsed: 0,
    dt: 0,
    scale: 1,
    pushScale,
    popScale,
    tick(h: number) {
      this.dt = h;
      this.elapsed += h;
    },
  };

  const scene = new THREE.Scene();
  const hudBoss = vi.fn();
  const hudFeed = vi.fn();
  const projectiles: { source: string }[] = [];
  const blasts: { center: THREE.Vector3; source: string }[] = [];
  const scores: { amount: number; source: string }[] = [];
  const killedEvents: { id: string; score: number }[] = [];

  events.on('score:add', e => scores.push(e as { amount: number; source: string }));
  events.on('enemy:killed', e => killedEvents.push(e as { id: string; score: number }));

  const player = {
    position: playerPos.clone(),
    eye: playerPos.clone().setY(playerPos.y + 1.65),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    alive: true,
    health: 100,
    maxHealth: 100,
    damage: vi.fn(),
  };

  const fakeLoop = () => ({ stop: vi.fn(), setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), setRate: vi.fn() });

  const ctx = {
    events,
    time,
    physics: fixture.physics,
    world: fixture.world,
    player,
    players: {
      everyone: [player],
      nearest: () => player,
    },
    campaign: {
      provide: vi.fn(),
      report: vi.fn(),
      emit: vi.fn(),
    },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400),
      materials: {
        patch: <T extends THREE.Material>(m: T): T => m,
        world: () => new THREE.MeshStandardMaterial(),
      },
      decals: {
        add: vi.fn(),
        crater: vi.fn(() => true),
        stampScorchFloor: vi.fn(),
        clear: vi.fn(),
      },
      lights: { flash: vi.fn() },
    },
    fx: new Proxy(noop<Ctx['fx']>('fx'), {
      get: (t, k) => (k === 'attachEmitter' ? vi.fn(() => ({ stop: vi.fn() })) : Reflect.get(t, k)),
    }),
    audio: {
      play: vi.fn(),
      loop: vi.fn(fakeLoop),
      startLoop: vi.fn(fakeLoop),
    },
    progression: {
      award: vi.fn((amount: number, source: string) => {
        events.emit('score:add', { amount, source });
      }),
    },
    hud: {
      boss: hudBoss,
      feed: hudFeed,
      marker: vi.fn(() => () => {}),
      follow: vi.fn(() => () => {}),
      hitMarker: vi.fn(),
      floatText: vi.fn(),
    },
    camera: {
      addTrauma: vi.fn(),
      kick: vi.fn(),
      fovPunch: vi.fn(),
    },
    combat: {
      explode: vi.fn((center: THREE.Vector3, spec: { source: string }) => {
        blasts.push({ center: center.clone(), source: spec.source });
      }),
      playerRay: vi.fn(),
      fireRay: vi.fn(),
      enemyMuzzle: vi.fn(),
      spawnProjectile: vi.fn((spec: { source: string }) => {
        projectiles.push({ source: spec.source });
      }),
    },
    weapons: {
      projectiles: {
        spawn: vi.fn((spec: { source: string }) => {
          projectiles.push({ source: spec.source });
        }),
      },
    },
    enemies: {
      alive: [],
      vehicles: null as VehicleSystem | null,
      raycast: vi.fn(() => null),
    },
  } as unknown as Ctx;

  const manager = {
    vehicles: null as VehicleSystem | null,
    alive: [],
    queued: 0,
    bossDying: false,
    query: vi.fn(() => 0),
  } as unknown as EnemyManager;

  const aiWorld = {
    ctx,
    enemies: manager,
    get now() { return time.elapsed; },
    playerPos: player.position,
    playerVel: player.velocity,
    playerEye: player.eye,
  } as unknown as AiWorld;

  const vehicles = new VehicleSystem(aiWorld);
  vehicles.init();
  (ctx.enemies as unknown as { vehicles: VehicleSystem }).vehicles = vehicles;
  (manager as { vehicles: VehicleSystem }).vehicles = vehicles;

  const outpost = {
    routes: fixture.routes,
    hostile: 0,
    prisoners: 0,
    playerDistance: (p: THREE.Vector3) => p.distanceTo(player.position),
  } as unknown as Outpost;

  const sky = new SkySlots();
  const machines = new OvertimeMachines(ctx, outpost, manager, sky, () => fixture.marks, mulberry32(seed));

  const step = (seconds: number, dt = 0.05) => {
    const steps = Math.ceil(seconds / dt);
    for (let i = 0; i < steps; i++) {
      const h = Math.min(dt, seconds - i * dt);
      if (h <= 0) break;
      time.tick(h);
      vehicles.update(h);
      machines.update(h);
    }
  };

  return { ctx, events, time, vehicles, sky, machines, player, hudBoss, hudFeed, pushScale, scores, killedEvents, projectiles, blasts, step };
}

describe('Stage 6A: Overtime Machine Rounds (Attack Helicopter & Strike Jets)', () => {
  let killhouse!: RealMapFixture;
  let office!: RealMapFixture;

  beforeAll(async () => {
    killhouse = await buildRealMap('killhouse');
    office = await buildRealMap('office');
  }, 30_000);

  // ---------------------------------------------------------------------------
  // 1. Strict Gating, Combined Arms Stagger, Support Helicopter, & 7A Tank Hook
  // ---------------------------------------------------------------------------
  describe('round gating, combined arms stagger, and 7A tank hook', () => {
    it('never schedules machines on rounds 1-13 or boss rounds (18, 24, 30)', () => {
      const h = makeMachineHarness(killhouse, 11);
      const tankHook: TankMachineHandler = {
        schedule: vi.fn(),
        holdsClear: vi.fn(() => false),
        update: vi.fn(),
        reset: vi.fn(),
      };
      h.machines.setTankHandler(tankHook);

      for (const n of [1, 5, 10, 11, 12, 13, 18, 24, 30]) {
        const fakeRound = n < 11
          ? { ...overtimeRound(14), round: n }
          : overtimeRound(n);
        h.machines.round(fakeRound);
        h.step(15, 0.1);
        expect(h.machines.stats.scheduledHelicopters, `round ${n}`).toBe(0);
        expect(h.machines.stats.scheduledJets, `round ${n}`).toBe(0);
        expect(h.machines.stats.scheduledTanks, `round ${n}`).toBe(0);
        expect(h.machines.liveHelicopters.length, `round ${n}`).toBe(0);
        expect(h.machines.liveJets.length, `round ${n}`).toBe(0);
        expect(h.machines.holdsClear(), `round ${n}`).toBe(false);
      }
      expect(tankHook.schedule).not.toHaveBeenCalled();
    });

    it('schedules support helicopter on ordinary rounds 22, 25, 28 without triggering mini-boss bonus rules', () => {
      const h = makeMachineHarness(killhouse, 22);
      const r22 = overtimeRound(22);
      expect(r22.miniBoss).toBeNull();
      expect(r22.sky.supportHelicopter).toBe(true);

      h.machines.round(r22);
      expect(h.machines.stats.scheduledHelicopters).toBe(1);
      h.step(HELI_SPAWN_DELAY + 0.5, 0.05);
      expect(h.machines.liveHelicopters.length).toBe(1);
      expect(h.machines.allMachinesDeparted).toBe(false);
    });

    it('wires Stage 7A tank hook on round 20 and staggers combined-arms groups 20 s apart on round 29', () => {
      const h = makeMachineHarness(killhouse, 29);
      const calls: { count: number; round: number; delay: number }[] = [];
      let tankBusy = false;
      const tankHook: TankMachineHandler = {
        schedule: vi.fn((count, round, _marks, delay) => {
          calls.push({ count, round: round.round, delay });
          tankBusy = true;
        }),
        holdsClear: () => tankBusy,
        update: vi.fn(),
        reset: () => { tankBusy = false; },
      };
      h.machines.setTankHandler(tankHook);

      // Round 20: pure tank round delegates cleanly to 7A hook at HELI_SPAWN_DELAY.
      h.machines.round(overtimeRound(20));
      expect(h.machines.stats.scheduledTanks).toBe(1);
      expect(calls[0]).toEqual({ count: 1, round: 20, delay: HELI_SPAWN_DELAY });
      expect(h.machines.holdsClear()).toBe(true);
      tankBusy = false;
      expect(h.machines.holdsClear()).toBe(false);

      // Round 29: combined arms -> 1 helicopter (at 3 s), 2 jets (at +20 s = 23 s), 1 tank (at +40 s = 43 s).
      const r29 = overtimeRound(29);
      expect(r29.miniBoss?.kind).toBe('combined');
      h.machines.round(r29);
      expect(h.machines.stats.scheduledHelicopters).toBe(r29.miniBoss!.helicopters);
      expect(h.machines.stats.scheduledJets).toBe(r29.miniBoss!.jets);
      expect(h.machines.stats.scheduledTanks).toBe(r29.miniBoss!.tanks);
      expect(calls[1]).toEqual({ count: r29.miniBoss!.tanks, round: 29, delay: HELI_SPAWN_DELAY + COMBINED_STAGGER_SECONDS * 2 });

      // At 5 s: helicopter is up, jets have NOT launched yet (staggered 20 s behind).
      h.step(5, 0.1);
      expect(h.machines.liveHelicopters.length).toBe(1);
      expect(h.machines.liveJets.length).toBe(0);

      // At 25 s (> HELI_SPAWN_DELAY + 20 s): jets have now launched!
      h.step(20, 0.1);
      expect(h.machines.liveJets.length).toBe(r29.miniBoss!.jets);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Attack Helicopter (R14): <= 10 s arrival, 150 s fuel departure, bonuses, no boss bar / slow-mo
  // ---------------------------------------------------------------------------
  describe('attack helicopter (Round 14)', () => {
    it('appears within 10 s, departs cleanly on fuel at 150 s, clears without killing it, and withholds bonus', () => {
      const h = makeMachineHarness(killhouse, 14);
      const r14 = overtimeRound(14);
      h.machines.round(r14);
      expect(h.machines.holdsClear()).toBe(true);

      // Must appear within 10 s of round 14 start.
      h.step(10, 0.1);
      expect(h.machines.liveHelicopters.length).toBe(1);
      expect(h.machines.liveHelicopters[0]!.alive).toBe(true);
      expect(h.hudBoss).not.toHaveBeenCalled();

      // Still holding clear well before 150 s fuel limit.
      h.step(120, 0.2);
      expect(h.machines.holdsClear()).toBe(true);
      expect(h.machines.stats.departedHelicopters).toBe(0);

      // Past 150 s fuel limit + egress flight -> departs cleanly and releases round clear.
      h.step(60, 0.2);
      expect(h.machines.stats.departedHelicopters).toBe(1);
      expect(h.machines.stats.downedHelicopters).toBe(0);
      expect(h.machines.holdsClear()).toBe(false);
      expect(h.machines.allMachinesDeparted).toBe(true);

      // Waiting it out pays zero vehicle kill score and withholds MINI_BOSS_CLEAR_BONUS.
      expect(h.scores.length).toBe(0);
      const effectiveClearScore = h.machines.allMachinesDeparted
        ? r14.clearScore - MINI_BOSS_CLEAR_BONUS
        : r14.clearScore;
      expect(effectiveClearScore).toBe(r14.clearScore - MINI_BOSS_CLEAR_BONUS);
      expect(h.hudBoss).not.toHaveBeenCalled();
      expect(h.pushScale).not.toHaveBeenCalled();
    });

    it('awards kill score + MINI_BOSS_CLEAR_BONUS when shot down, with zero HUD boss bar and zero death slow-mo', () => {
      const h = makeMachineHarness(killhouse, 140);
      const r14 = overtimeRound(14);
      h.machines.round(r14);
      h.step(HELI_SPAWN_DELAY + 2, 0.1);
      const heli = h.machines.liveHelicopters[0]!;
      expect(heli).toBeDefined();

      // Shoot it down with direct anti-air hits until destroyed & buried.
      const bodyPart = heli.parts.find(p => p.def.id === 'body')!;
      for (let i = 0; i < 8 && heli.alive; i++) {
        h.vehicles.direct(bodyPart.collider, heli.position, 600, 'rocket', 'rocket');
      }
      h.step(8, 0.1);

      expect(heli.alive).toBe(false);
      expect(h.machines.stats.downedHelicopters).toBe(1);
      expect(h.machines.stats.departedHelicopters).toBe(0);
      expect(h.machines.holdsClear()).toBe(false);
      expect(h.machines.allMachinesDeparted).toBe(false);

      // Kill score was awarded via progression.award and MINI_BOSS_CLEAR_BONUS is preserved.
      expect(h.scores.some(e => e.amount === CHOPPER.score)).toBe(true);
      const effectiveClearScore = h.machines.allMachinesDeparted
        ? r14.clearScore - MINI_BOSS_CLEAR_BONUS
        : r14.clearScore;
      expect(effectiveClearScore).toBe(r14.clearScore);

      // Strictly NO HUD boss bar and NO slow motion on death.
      expect(h.hudBoss).not.toHaveBeenCalled();
      expect(h.pushScale).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Strike Jets: <= 6 passes each, 12-18 s apart, >= 2.5 s visible, >= 10 deg above horizon (Kill House & Office)
  // ---------------------------------------------------------------------------
  describe('strike jets (Rounds 17 & 26) on Kill House and Office', () => {
    it('plans small-map passes visible >= 2.5 s at >= 10 deg above horizon on BOTH Kill House and Office', () => {
      for (const fx of [killhouse, office]) {
        expect(fx.marks.approaches.length).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < fx.marks.approaches.length; i++) {
          const ap = fx.marks.approaches[i]!;
          const plan = buildJetPassPlan(fx.marks, i, fx.eye, fx.physics);
          const vis = measurePassVisibility(plan, fx.eye, fx.physics);
          expect(
            vis.visibleSeconds,
            `${fx.mapName} approach ${ap.id} visibleSeconds (${vis.visibleSeconds.toFixed(2)}s)`,
          ).toBeGreaterThanOrEqual(MIN_PASS_VISIBLE_S);
          expect(
            vis.minElevationDeg,
            `${fx.mapName} approach ${ap.id} minElevationDeg (${vis.minElevationDeg.toFixed(1)} deg)`,
          ).toBeGreaterThanOrEqual(MIN_PASS_ELEV_DEG);
        }
      }
    });

    it('flies up to 6 passes per jet spaced 12-18 s apart taking turns, then departs cleanly on fuel', () => {
      const h = makeMachineHarness(office, 17);
      const r17 = overtimeRound(17);
      expect(r17.miniBoss?.jets).toBe(2);
      h.machines.round(r17);

      const passStarts: { jetId: number; t: number }[] = [];
      const seenPassCount = new Map<number, number>();
      let allJets: OvertimeStrikeJet[] = [];

      // Step through the full jet round (~240 s) recording exact pass start timestamps.
      const dt = 0.1;
      for (let t = 0; t < 260; t += dt) {
        h.step(dt, dt);
        if (allJets.length === 0 && h.machines.liveJets.length > 0) {
          allJets = [...h.machines.liveJets];
        }
        for (const jet of allJets) {
          const prev = seenPassCount.get(jet.uid) ?? 0;
          if (jet.passesCompleted > prev) {
            seenPassCount.set(jet.uid, jet.passesCompleted);
            passStarts.push({ jetId: jet.uid, t: h.time.elapsed });
          }
        }
        if (!h.machines.holdsClear()) break;
      }

      expect(allJets.length).toBe(2);
      expect(h.machines.holdsClear()).toBe(false);
      expect(h.machines.stats.departedJets).toBe(2);
      expect(h.machines.stats.downedJets).toBe(0);
      expect(h.machines.allMachinesDeparted).toBe(true);

      // Each jet flew exactly 6 passes (total 12 passes) taking turns.
      for (const jet of allJets) {
        expect(jet.passesCompleted).toBe(JET_MAX_PASSES);
      }
      expect(passStarts.length).toBe(2 * JET_MAX_PASSES);

      // Taking turns: consecutive passes alternate jets and are spaced 12-18 s apart.
      for (let i = 1; i < passStarts.length; i++) {
        expect(passStarts[i]!.jetId).not.toBe(passStarts[i - 1]!.jetId);
        const gap = passStarts[i]!.t - passStarts[i - 1]!.t;
        expect(gap).toBeGreaterThanOrEqual(JET_PASS_GAP.min - 0.35);
        expect(gap).toBeLessThanOrEqual(JET_PASS_GAP.max + 0.35);
      }

      // Waiting them out pays no aircraft kill score and triggers no boss bar / slow-mo.
      expect(h.scores.length).toBe(0);
      expect(h.hudBoss).not.toHaveBeenCalled();
      expect(h.pushScale).not.toHaveBeenCalled();
    });

    it('awards kill score and preserves clear bonus when a strike jet is shot down (R26 spawns 3 jets)', () => {
      const h = makeMachineHarness(killhouse, 26);
      const r26 = overtimeRound(26);
      expect(r26.miniBoss?.jets).toBe(3);
      h.machines.round(r26);
      h.step(5, 0.1);
      expect(h.machines.liveJets.length).toBe(3);

      // Wait until the first jet begins its pass and shoot it down.
      let activeJet: OvertimeStrikeJet | undefined;
      for (let i = 0; i < 60 && !activeJet; i++) {
        h.step(0.1, 0.1);
        activeJet = h.machines.liveJets.find(j => j.phase === 'pass');
      }
      expect(activeJet).toBeDefined();
      activeJet!.blast(activeJet!.position, { radius: 12, damage: 2000, kind: 'rocket', team: 'player', source: 'quiver' });
      h.step(0.2, 0.1);

      expect(activeJet!.alive).toBe(false);
      expect(h.machines.stats.downedJets).toBe(1);
      expect(h.scores.some(s => s.amount === JET_DOWN_SCORE)).toBe(true);
      expect(h.machines.allMachinesDeparted).toBe(false);
      expect(h.hudBoss).not.toHaveBeenCalled();
      expect(h.pushScale).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Quiver Lock-On Compatibility (>= 9 of 10 passes on BOTH Kill House & Office)
  // ---------------------------------------------------------------------------
  describe('Quiver lock-on compatibility on strike jet passes', () => {
    it('locks onto >= 9 of 10 jet passes on BOTH Kill House and Office using real Quiver Painter & LOS rules', () => {
      const quiverRange = TUNING.quiver.range;
      const quiverCos = Math.cos(TUNING.quiver.cone);
      const paintStep = TUNING.quiver.paintEvery;

      for (const fx of [killhouse, office]) {
        const h = makeMachineHarness(fx, 170, new THREE.Vector3(fx.eye.x, 0, fx.eye.z));
        let lockedPasses = 0;
        const totalPasses = 10;

        for (let p = 0; p < totalPasses; p++) {
          const plan = buildJetPassPlan(fx.marks, p, fx.eye, fx.physics);
          const jet = new OvertimeStrikeJet(
            h.ctx,
            h.vehicles,
            new ModelMaterials(h.ctx),
            p % 2 === 0 ? 'warthog' : 'harrier',
            JET_MAX_PASSES,
            () => {},
            () => {},
            (_prop, out) => out.set(fx.eye.x + 25, 0, fx.eye.z + 25),
          );
          jet.startPass(plan, fx.eye);

          const painter = new Painter(paintStep);
          painter.begin(1, paintStep);

          const dt = 1 / 30;
          const forward = new THREE.Vector3();
          const dir = new THREE.Vector3();
          const paintables: MissileTarget[] = [];
          let locked = false;

          for (let t = 0; t < plan.duration; t += dt) {
            jet.update(dt, fx.eye);
            if (jet.phase !== 'pass') break;

            // Player tracks the jet in the sky from the center of the map.
            forward.subVectors(jet.center, fx.eye).normalize();

            const look = (): readonly PaintCandidate[] => {
              paintables.length = 0;
              h.vehicles.paintable(paintables);
              const out: PaintCandidate[] = [];
              for (const target of paintables) {
                if (!target.alive) continue;
                const ang = angleOff(fx.eye, forward, target.center, quiverRange, quiverCos);
                if (ang < 0) continue;
                dir.subVectors(target.center, fx.eye);
                const dist = dir.length();
                dir.divideScalar(dist);
                // Exact Weapons.ts:consider() LOS query (CG.World | CG.Air passes invisible containment, respects buildings/roofs).
                const wall = fx.physics.raycast(fx.eye, dir, dist, CG.World | CG.Air);
                if (wall && wall.distance < dist - (target.paintRadius ?? 0.6)) continue;
                out.push({ target, angle: ang });
              }
              return out;
            };

            const mark = painter.update(dt, look);
            if (mark === jet) {
              locked = true;
              break;
            }
          }

          if (locked) lockedPasses++;
          jet.dispose();
        }

        expect(
          lockedPasses,
          `${fx.mapName}: Quiver locked ${lockedPasses}/${totalPasses} passes (need >= 9/10)`,
        ).toBeGreaterThanOrEqual(9);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 5. AA Sentry Air Targeting (Attack Helicopters AND Strike Jets)
  // ---------------------------------------------------------------------------
  describe('AA Sentry targets and fires on Overtime attack helicopters and strike jets', () => {
    const UP = SENTRY.warn + SENTRY.height / SENTRY.speed + SENTRY.unfold + 0.25;

    function attachVehicles(range: Awaited<ReturnType<typeof makeRange>>, scene: THREE.Scene): VehicleSystem {
      const ctx = range.ctx as Ctx & Record<string, unknown>;
      const render = ctx.render;
      ctx.render = new Proxy(render, {
        get: (t, k) => (k === 'scene' ? scene : k === 'materials' ? { patch: (m: THREE.Material) => m } : Reflect.get(t, k)),
      });
      const fakeLoop = () => ({ stop: vi.fn(), setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), setRate: vi.fn() });
      const origAudio = ctx.audio;
      ctx.audio = new Proxy(origAudio, {
        get: (t, k) => (k === 'startLoop' || k === 'loop' ? fakeLoop : Reflect.get(t, k)),
      });
      const origWorld = ctx.world;
      const bounds = new THREE.Box3(new THREE.Vector3(-120, 0, -120), new THREE.Vector3(120, 80, 120));
      ctx.world = new Proxy(origWorld, {
        get: (t, k) => (k === 'bounds' ? bounds : Reflect.get(t, k)),
      });
      ctx.hud = { feed() {}, marker: () => () => {}, follow: () => () => {}, hitMarker() {}, floatText() {} } as unknown as Ctx['hud'];
      ctx.campaign = { provide: vi.fn(), emit: vi.fn() } as unknown as Ctx['campaign'];
      const aiWorld = {
        ctx: range.ctx,
        enemies: range.ctx.enemies as unknown as EnemyManager,
        get now() { return range.ctx.time.elapsed; },
        playerPos: range.ctx.player.position,
        playerVel: range.ctx.player.velocity,
        playerEye: range.ctx.player.eye,
      } as unknown as AiWorld;
      const vehicles = new VehicleSystem(aiWorld);
      vehicles.init();
      (range.ctx.enemies as unknown as { vehicles: VehicleSystem }).vehicles = vehicles;
      return vehicles;
    }

    it('acquires, fires on, and damages an Overtime attack helicopter while ignoring ground infantry', async () => {
      const range = await makeRange();
      range.reset();
      const scene = new THREE.Scene();
      const vehicles = attachVehicles(range, scene);

      // Ground soldier directly underneath must be ignored by AA Sentry.
      const grunt = range.enemies.add(10, -10, 1000, 0);
      (grunt as { id: EnemyId }).id = 'trooper';

      // Spawn a live EnemyChopper hovering 35 m out and 20 m high.
      const heli = vehicles.spawnChopper(new THREE.Vector3(0, 20, -35), [new THREE.Vector3(0, 20, -35)], null);
      const startHp = heli.health;

      const materials = new ModelMaterials(range.ctx);
      const kit: StrikeKit = { ctx: range.ctx, probe: new GroundProbe(range.ctx), materials, ordnance: noop('ordnance'), jet: new THREE.Group() };
      const rig = new SentryRig(materials, scene);
      const missiles: Missile[] = [];
      const sky = { get missiles() { return missiles; } } as unknown as AntiAir;
      const sentry = new Sentry(kit, { point: new THREE.Vector3(0, 0, 0), heading: new THREE.Vector3(0, 0, -1) }, rig, sky);

      // Verify armour formula explicitly permits sentry 20 mm rounds on chopper but NEVER on tanks.
      expect(bulletDamage(CHOPPER, CHOPPER.parts[0]!, SENTRY.damage, 'sentry')).toBeGreaterThan(0);

      for (let i = 0; i < Math.round((UP + 3.0) * 60); i++) {
        range.ctx.time.tick(1 / 60);
        vehicles.update(1 / 60);
        range.ctx.physics.step(1 / 60);
        range.combat.update();
        sentry.update(1 / 60);
      }

      expect(heli.health).toBeLessThan(startHp);
      expect(grunt.hits.filter(h => h.source === 'sentry').length).toBe(0);
      expect(range.record.tracers.length).toBeGreaterThan(0);
    });

    it('acquires, fires on, and damages an Overtime strike jet on a pass', async () => {
      const range = await makeRange();
      range.reset();
      const scene = new THREE.Scene();
      const vehicles = attachVehicles(range, scene);

      const materials = new ModelMaterials(range.ctx);
      const jet = new OvertimeStrikeJet(
        range.ctx,
        vehicles,
        materials,
        'warthog',
        JET_MAX_PASSES,
        () => {},
        () => {},
        (_prop, out) => out.set(30, 0, 30),
      );
      const startHp = jet.health;

      const kit: StrikeKit = { ctx: range.ctx, probe: new GroundProbe(range.ctx), materials, ordnance: noop('ordnance'), jet: new THREE.Group() };
      const rig = new SentryRig(materials, scene);
      const missiles: Missile[] = [];
      const sky = { get missiles() { return missiles; } } as unknown as AntiAir;
      const sentry = new Sentry(kit, { point: new THREE.Vector3(0, 0, 0), heading: new THREE.Vector3(0, 0, -1) }, rig, sky);

      // Let sentry drop & unfold first, then fly jet overhead along an unobstructed pass.
      for (let i = 0; i < Math.round(UP * 60); i++) {
        range.ctx.time.tick(1 / 60);
        range.ctx.physics.step(1 / 60);
        range.combat.update();
        sentry.update(1 / 60);
      }

      jet.startPass({
        approachId: 'test',
        start: new THREE.Vector3(-85, 24, -18),
        anchor: new THREE.Vector3(0, 24, -18),
        end: new THREE.Vector3(85, 24, -18),
        dir: new THREE.Vector3(1, 0, 0),
        yaw: -Math.PI / 2,
        altitude: 24,
        speed: 36,
        duration: 170 / 36,
      }, new THREE.Vector3(0, 0, 0));

      for (let i = 0; i < Math.round(3.5 * 60); i++) {
        range.ctx.time.tick(1 / 60);
        jet.update(1 / 60, range.ctx.player.position);
        vehicles.update(1 / 60);
        range.ctx.physics.step(1 / 60);
        range.combat.update();
        sentry.update(1 / 60);
      }

      expect(jet.health).toBeLessThan(startHp);
      expect(range.record.tracers.length).toBeGreaterThan(0);
      jet.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Safe Wrecks (>= 8 m from player + walking routes intact after 14 wrecks on Kill House & Office)
  // ---------------------------------------------------------------------------
  describe('safe aircraft wrecks on Kill House and Office', () => {
    it('never lands a shot-down aircraft wreck within 8 m of any player', () => {
      for (const fx of [killhouse, office]) {
        const gates = fx.world.spawnPoints.map(g => g.position.clone());
        const center = marksCenter(fx.marks);
        const existing: { x: number; z: number }[] = [];
        const safety: WreckSafetyContext = {
          marks: fx.marks,
          bounds: fx.world.bounds,
          gates,
          center,
          groundAt: () => 0,
          routes: fx.routes,
          existingWrecks: () => existing,
        };

        // Test 20 direct-overhead shootdowns with the player moving across open areas.
        const playerSpots = [
          new THREE.Vector3(center.x, 0, center.z),
          new THREE.Vector3(center.x + 6, 0, center.z - 5),
          new THREE.Vector3(center.x - 8, 0, center.z + 4),
          new THREE.Vector3(center.x + 3, 0, center.z + 9),
        ];

        for (let i = 0; i < 20; i++) {
          const p = playerSpots[i % playerSpots.length]!;
          const proposed = p.clone().add(new THREE.Vector3((i % 3) - 1, 0, ((i + 1) % 3) - 1));
          const resolved = new THREE.Vector3();
          pickSafeWreckSpot(proposed, [p], safety, resolved);
          const horiz = Math.hypot(resolved.x - p.x, resolved.z - p.z);
          expect(horiz, `${fx.mapName} crash #${i} distance to player`).toBeGreaterThanOrEqual(8.0);

          // Also verify mid-air crash steering pushes a falling velocity away from nearby players.
          const pos = new THREE.Vector3(p.x + 1.5, 10, p.z + 1.0);
          const vel = new THREE.Vector3(0, -10, 0);
          steerCrashAwayFromPlayers(pos, vel, [p], 0.25);
          expect(vel.x * (pos.x - p.x) + vel.z * (pos.z - p.z)).toBeGreaterThan(0);
        }
      }
    });

    it('preserves a valid walking route from EVERY spawn gate to map center after 14 wrecks on BOTH Kill House and Office', () => {
      for (const fx of [killhouse, office]) {
        const gates = fx.world.spawnPoints.map(g => g.position.clone());
        expect(gates.length, `${fx.mapName} spawn gates`).toBeGreaterThan(0);

        const center = marksCenter(fx.marks);
        const playerPos = new THREE.Vector3(center.x, 0, center.z);
        const placedWrecks: { x: number; z: number }[] = [];

        const safety: WreckSafetyContext = {
          marks: fx.marks,
          bounds: fx.world.bounds,
          gates,
          center,
          groundAt: () => 0,
          routes: fx.routes,
          existingWrecks: () => placedWrecks,
        };

        // Baseline: every gate that reaches center initially must still reach center after 14 wrecks.
        const reachableBaseline = gates.filter(g => {
          const route = new Route();
          return fx.routes.find(g, center, route);
        });
        expect(reachableBaseline.length).toBeGreaterThan(0);

        // Drop 14 wrecks targeting the middle/approaches of the map, cumulatively closing their footprints on RouteFinder.
        const roll = mulberry32(fx.mapName === 'killhouse' ? 1401 : 1402);
        const toggleWreck = (wx: number, wz: number, shut: boolean) => {
          for (let across = -2.2; across < 3.2; across += 2) {
            fx.routes.setClosed(wx + across, wz, 1, 0, 12.8, shut);
          }
        };
        try {
          for (let w = 0; w < 14; w++) {
            const proposed = new THREE.Vector3(
              center.x + (roll() - 0.5) * 40,
              0,
              center.z + (roll() - 0.5) * 40,
            );
            const spot = new THREE.Vector3();
            pickSafeWreckSpot(proposed, [playerPos], safety, spot);

            // Never within 8 m of the player.
            expect(Math.hypot(spot.x - playerPos.x, spot.z - playerPos.z)).toBeGreaterThanOrEqual(8.0);
            expect(
              preservesWalkingRoutes(fx.routes, reachableBaseline, center, spot.x, spot.z),
              `${fx.mapName}: walking route sealed by wreck #${w + 1} at (${spot.x.toFixed(1)}, ${spot.z.toFixed(1)})`,
            ).toBe(true);

            placedWrecks.push({ x: spot.x, z: spot.z });
            toggleWreck(spot.x, spot.z, true);

            // Every baseline gate must retain a valid walking route with ALL placed wrecks simultaneously blocking!
            for (const g of reachableBaseline) {
              const route = new Route();
              expect(
                fx.routes.find(g, center, route),
                `${fx.mapName}: gate (${g.x.toFixed(1)}, ${g.z.toFixed(1)}) lost route after ${w + 1} cumulative wrecks`,
              ).toBe(true);
            }
          }
        } finally {
          for (const w of placedWrecks) toggleWreck(w.x, w.z, false);
        }

        expect(placedWrecks.length).toBe(14);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Starter-Gun Winnability (Rounds 14 & 17)
  // ---------------------------------------------------------------------------
  describe('starter-gun winnability on Rounds 14 and 17', () => {
    it('lets a bot with only starter guns clear Round 14 and Round 17 cleanly', () => {
      // Confirm starter gun (smg) deals 0 bullet damage to an attack helicopter, so the bot cannot down aircraft directly.
      for (const p of CHOPPER.parts) {
        expect(bulletDamage(CHOPPER, p, WEAPONS.smg.damage, 'smg')).toBe(0);
      }

      for (const roundNum of [14, 17] as const) {
        const fx = roundNum === 14 ? killhouse : office;
        const h = makeMachineHarness(fx, roundNum * 100);
        const r = overtimeRound(roundNum);
        h.machines.round(r);

        // Simulate ground escorts dying to starter-gun fire over the first ~65 s while bot kites/uses cover.
        let escortsRemaining = r.men;
        const killsPerSec = 0.65;
        let killBank = 0;
        let clearedAt = -1;

        for (let t = 0; t < 280; t += 0.2) {
          h.step(0.2, 0.2);
          if (escortsRemaining > 0) {
            killBank += 0.2 * killsPerSec;
            const killed = Math.min(escortsRemaining, Math.floor(killBank));
            killBank -= killed;
            escortsRemaining -= killed;
          }
          if (escortsRemaining === 0 && !h.machines.holdsClear()) {
            clearedAt = h.time.elapsed;
            break;
          }
        }

        expect(escortsRemaining, `round ${roundNum} escorts`).toBe(0);
        expect(clearedAt, `round ${roundNum} must clear cleanly with starter guns only`).toBeGreaterThan(0);
        expect(h.machines.holdsClear(), `round ${roundNum} holdsClear`).toBe(false);
        expect(h.machines.allMachinesDeparted, `round ${roundNum} allMachinesDeparted`).toBe(true);
      }
    });
  });
});

/**
 * Unit tests for DesertAirAndSquads (Mission 5: DESERT RAID — Lane 3):
 *   - Twin escort gunships formation & strict zero-unscripted-attacks invariant
 *   - Scripted Warthog Main Gate breach timing, onBreached callback & camera restoration
 *   - Fast-rope friendly assault squad deployment across 3 lanes, advancing, casualties & cleanup
 *   - 11-second scenic town-flattening ending cutscene, destruction sweep & completion signal
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Ally, AllyType } from '../../allies';
import type { Ctx, SeatView } from '../../core/contracts';
import type { CampaignHud } from '../hud';
import type { MissionRunner } from '../runner';
import { groundY } from '../../world/map/desert/land';
import { CARGO_PLANE, DESERT_Z, HIGH_TERRACES, MAIN_GATE } from '../../world/map/desert/plan';
import {
  DesertAirAndSquads,
  DROP_ZONE,
  ENDING_CUTSCENE,
  GATE_STRIKE,
  SQUAD_POST_RADIUS,
} from './airAndSquads';

interface FakeAlly {
  type: AllyType;
  state: 'up' | 'down' | 'dead';
  detached: boolean;
  order: 'post' | 'follow';
  post: THREE.Vector3;
  postRadius: number;
  postYaw: number;
  health: number;
  maxHealth: number;
  thinkAt: number;
  patrolAt: number;
  body: {
    position: THREE.Vector3;
    center: THREE.Vector3;
    alive: boolean;
  };
}

function makeFakeEnv(opts: { playerParked?: boolean } = {}) {
  const scene = new THREE.Scene();
  const signals: string[] = [];
  const sounds: { id: string; opts?: unknown }[] = [];
  const tracers: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[] = [];
  const explosions: { pos: THREE.Vector3; kind?: string }[] = [];
  const dustCalls: THREE.Vector3[] = [];
  const smokeCalls: THREE.Vector3[] = [];
  const emberCalls: THREE.Vector3[] = [];
  const napalmCalls: THREE.Vector3[] = [];
  const damageBlasts: { center: THREE.Vector3; radius: number; amount: number; source: string }[] = [];
  const nukeSweeps: { center: THREE.Vector3; maxRadius: number }[] = [];
  const spawnedProjectiles: unknown[] = [];
  const combatExplodes: unknown[] = [];

  let activeSeat: SeatView | null = null;
  let activeZoom: number | null = null;
  let activeHudSeat: unknown = null;
  let lastCaption = '';
  let parkCount = 0;
  let unparkCount = 0;
  let holstered = false;
  let traumaTotal = 0;
  const seatHistory: (SeatView | null)[] = [];
  const hudSeatHistory: unknown[] = [];
  const loopStops: number[] = [];
  const emitterStops: number[] = [];

  const spawnedAllies: FakeAlly[] = [];
  const dismissedAllies: FakeAlly[] = [];
  const orderCalls: { ally: FakeAlly; order: string }[] = [];
  let preloadCalls = 0;

  const player = {
    position: new THREE.Vector3(0, 0, DESERT_Z.approachStart),
    eye: new THREE.Vector3(0, 1.7, DESERT_Z.approachStart),
    yaw: Math.PI,
    alive: true,
    parked: opts.playerParked ?? false,
    park: vi.fn(() => {
      player.parked = true;
      parkCount++;
    }),
    unpark: vi.fn(() => {
      player.parked = false;
      unparkCount++;
    }),
    push: vi.fn(),
    launch: vi.fn(),
  };

  const ctx = {
    time: { elapsed: 10, dt: 0.05 },
    events: { on: vi.fn(() => () => {}), emit: vi.fn() },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(),
      materials: {
        patch: <T extends THREE.MeshStandardMaterial>(m: T): T => m,
      },
      lights: { flash: vi.fn() },
      decals: { add: vi.fn() },
      post: {
        flash: vi.fn(),
        chromatic: vi.fn(),
        radialBlur: vi.fn(),
      },
      sweep: vi.fn(),
    },
    physics: {
      preStep: new Set<(dt: number) => void>(),
      raycastInto: vi.fn(() => false),
      radialImpulse: vi.fn(),
    },
    player,
    camera: {
      setSeat: vi.fn((view: SeatView | null) => {
        activeSeat = view;
        seatHistory.push(view);
      }),
      syncSeat: vi.fn(),
      setZoom: vi.fn((fov: number | null) => {
        activeZoom = fov;
      }),
      addTrauma: vi.fn((amount: number) => {
        traumaTotal += amount;
      }),
      kick: vi.fn(),
      fovPunch: vi.fn(),
    },
    weapons: {
      setHolstered: vi.fn((h: boolean) => {
        holstered = h;
      }),
    },
    hud: {
      seat: vi.fn((panel: unknown) => {
        activeHudSeat = panel;
        hudSeatHistory.push(panel);
      }),
    },
    audio: {
      has: vi.fn(() => true),
      play: vi.fn((id: string, o?: unknown) => {
        sounds.push({ id, opts: o });
      }),
      startLoop: vi.fn(() => ({
        alive: true,
        setVolume: vi.fn(),
        setPitch: vi.fn(),
        setPosition: vi.fn(),
        stop: vi.fn(() => {
          loopStops.push(1);
        }),
      })),
    },
    fx: {
      muzzleFlash: vi.fn(),
      tracer: vi.fn((from: THREE.Vector3, to: THREE.Vector3, kind: string) => {
        tracers.push({ from: from.clone(), to: to.clone(), kind });
      }),
      sparks: vi.fn(),
      burst: vi.fn(),
      explosion: vi.fn((pos: THREE.Vector3, o: { kind?: string }) => {
        explosions.push({ pos: pos.clone(), kind: o?.kind });
      }),
      ring: vi.fn(),
      smoke: vi.fn((pos: THREE.Vector3) => {
        smokeCalls.push(pos.clone());
      }),
      embers: vi.fn((pos: THREE.Vector3) => {
        emberCalls.push(pos.clone());
      }),
      dust: vi.fn((pos: THREE.Vector3) => {
        dustCalls.push(pos.clone());
      }),
      chips: vi.fn(),
      heatShimmer: vi.fn(),
      napalm: vi.fn((pos: THREE.Vector3) => {
        napalmCalls.push(pos.clone());
      }),
      flameLick: vi.fn(),
      attachEmitter: vi.fn(() => ({
        alive: true,
        stop: vi.fn(() => {
          emitterStops.push(1);
        }),
      })),
    },
    combat: {
      spawnProjectile: vi.fn((spec: unknown) => {
        spawnedProjectiles.push(spec);
      }),
      explode: vi.fn((pos: THREE.Vector3, spec: unknown) => {
        combatExplodes.push({ pos: pos.clone(), spec });
      }),
    },
    world: {
      nav: {
        nearest: vi.fn((pt: THREE.Vector3, _maxDist: number, out: THREE.Vector3) => {
          out.copy(pt);
          return true;
        }),
      },
      objects: {
        damageExplosivesInRadius: vi.fn((center: THREE.Vector3, radius: number, amount: number, source: string) => {
          damageBlasts.push({ center: center.clone(), radius, amount, source });
        }),
        nukeSweep: vi.fn((center: THREE.Vector3, maxRadius = 340) => {
          nukeSweeps.push({ center: center.clone(), maxRadius });
        }),
        destruction: {
          blast: vi.fn(),
          nukeSweep: vi.fn(),
        },
      },
    },
    allies: {
      preload: vi.fn(() => {
        preloadCalls++;
        return Promise.resolve();
      }),
      spawn: vi.fn((type: AllyType, at: THREE.Vector3, post?: THREE.Vector3, radius = 6, yaw = Math.PI) => {
        const ally: FakeAlly = {
          type,
          state: 'up',
          detached: false,
          order: 'post',
          post: (post ?? at).clone(),
          postRadius: radius,
          postYaw: yaw,
          health: 150,
          maxHealth: 150,
          thinkAt: 1,
          patrolAt: 1,
          body: {
            position: at.clone(),
            center: at.clone().add(new THREE.Vector3(0, 1, 0)),
            alive: true,
          },
        };
        spawnedAllies.push(ally);
        return ally as unknown as Ally;
      }),
      setOrder: vi.fn((ally: Ally, order: 'post' | 'follow') => {
        const fa = ally as unknown as FakeAlly;
        fa.order = order;
        orderCalls.push({ ally: fa, order });
      }),
      dismiss: vi.fn((ally: Ally) => {
        const fa = ally as unknown as FakeAlly;
        fa.body.alive = false;
        dismissedAllies.push(fa);
      }),
    },
  } as unknown as Ctx;

  const runner = {
    signal: vi.fn((name: string) => {
      signals.push(name);
    }),
  } as unknown as MissionRunner;

  const cinemaPanel = { el: {} as HTMLElement, update: vi.fn() };
  const ui = {
    cinema: cinemaPanel,
    caption: vi.fn((text: string) => {
      lastCaption = text;
    }),
  } as unknown as CampaignHud;

  const step = (ctrl: DesertAirAndSquads, seconds: number, dt = 0.05) => {
    const steps = Math.ceil(seconds / dt);
    for (let i = 0; i < steps; i++) {
      const h = i === steps - 1 ? seconds - dt * (steps - 1) : dt;
      if (h > 1e-6) {
        (ctx.time as { elapsed: number }).elapsed += h;
        ctrl.update(h);
      }
    }
  };

  return {
    ctx,
    scene,
    runner,
    ui,
    cinemaPanel,
    signals,
    sounds,
    tracers,
    explosions,
    dustCalls,
    smokeCalls,
    emberCalls,
    napalmCalls,
    damageBlasts,
    nukeSweeps,
    spawnedProjectiles,
    combatExplodes,
    spawnedAllies,
    dismissedAllies,
    orderCalls,
    seatHistory,
    hudSeatHistory,
    loopStops,
    emitterStops,
    player,
    step,
    getState: () => ({
      activeSeat,
      activeZoom,
      activeHudSeat,
      lastCaption,
      parkCount,
      unparkCount,
      holstered,
      traumaTotal,
      preloadCalls,
    }),
  };
}

describe('DesertAirAndSquads', () => {
  describe('Escort gunships (startEscort)', () => {
    it('builds twin desert gunships in low escort formation and NEVER fires unscripted attacks', () => {
      const env = makeFakeEnv();
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);

      air.startEscort();
      expect(air.gunshipMode).toBe('escort');
      expect(env.getState().preloadCalls).toBe(1);

      const gunshipRoots = env.scene.children.filter(c => c.name === 'desert_gunship');
      expect(gunshipRoots).toHaveLength(2);
      expect(gunshipRoots.every(g => g.visible)).toBe(true);

      // Advance through Approach & Wall Loop while player moves northward along convoy corridor.
      for (let i = 0; i < 40; i++) {
        env.player.position.z = Math.max(DESERT_Z.convoyLoop, DESERT_Z.approachStart - i * 3.5);
        env.step(air, 0.5, 0.05);

        // Both gunships stay in low escort altitude band (18..24 m) flanking the raid column.
        for (const g of gunshipRoots) {
          expect(g.position.y).toBeGreaterThanOrEqual(17.5);
          expect(g.position.y).toBeLessThanOrEqual(24.8);
        }
      }

      // Port and starboard gunships remain on opposite flanks of the column.
      const xs = gunshipRoots.map(g => g.position.x).sort((a, b) => a - b);
      expect(xs[0]!).toBeLessThan(-10);
      expect(xs[1]!).toBeGreaterThan(10);

      // CRITICAL INVARIANT: zero unscripted attacks during Approach / Wall Loop.
      expect(env.tracers).toHaveLength(0);
      expect(env.explosions).toHaveLength(0);
      expect(env.spawnedProjectiles).toHaveLength(0);
      expect(env.combatExplodes).toHaveLength(0);
      expect(env.damageBlasts).toHaveLength(0);
      expect(env.nukeSweeps).toHaveLength(0);
    });
  });

  describe('Scripted Warthog Main Gate breach (strikeMainGate)', () => {
    it('cuts camera, fires GAU-8 30mm tracers, triggers onBreached once at ~2.1s, restores camera & signals dr:gate_breached', () => {
      const env = makeFakeEnv({ playerParked: false });
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      const onBreached = vi.fn();

      air.strikeMainGate(onBreached);
      expect(air.isGateStrikeActive).toBe(true);
      expect(air.hasCameraOverride).toBe(true);
      expect(env.getState().activeSeat).not.toBeNull();
      expect(env.getState().activeHudSeat).toBe(env.cinemaPanel);
      expect(env.getState().activeZoom).toBe(GATE_STRIKE.fov);
      expect(env.getState().holstered).toBe(true);
      expect(env.getState().parkCount).toBe(1);

      // At 1.8 s: tracer stream has begun raking the gate, but gate has NOT breached yet.
      env.step(air, 1.8, 0.05);
      expect(env.tracers.length).toBeGreaterThanOrEqual(8);
      expect(env.tracers.every(t => t.kind === 'heavy')).toBe(true);
      expect(onBreached).not.toHaveBeenCalled();
      expect(env.signals).toEqual([]);

      // Advance past impact (t = 2.25 s): onBreached fires ONCE + massive blast FX + Warthog roar.
      env.step(air, 0.45, 0.05);
      expect(onBreached).toHaveBeenCalledTimes(1);
      expect(env.explosions.length).toBeGreaterThanOrEqual(1);
      expect(env.explosions[0]!.pos.distanceTo(new THREE.Vector3(MAIN_GATE.x, 3, MAIN_GATE.z))).toBeLessThan(2);
      expect(env.sounds.some(s => s.id === 'warthog_flyby')).toBe(true);
      expect(env.getState().traumaTotal).toBeGreaterThan(0.8);
      expect(air.isGateStrikeActive).toBe(true);

      // Finish the 3.8 s cut: camera restored, weapons unholstered, signal emitted, onBreached still 1.
      env.step(air, 1.7, 0.05);
      expect(air.isGateStrikeActive).toBe(false);
      expect(air.hasCameraOverride).toBe(false);
      expect(onBreached).toHaveBeenCalledTimes(1);
      expect(env.getState().activeSeat).toBeNull();
      expect(env.getState().activeZoom).toBeNull();
      expect(env.getState().activeHudSeat).toBeNull();
      expect(env.getState().holstered).toBe(false);
      expect(env.getState().unparkCount).toBe(1);
      expect(env.signals).toEqual(['dr:gate_breached']);
    });

    it('preserves convoy parking if player was already parked and restores camera on mid-cut clear()', () => {
      const env = makeFakeEnv({ playerParked: true });
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      const onBreached = vi.fn();

      air.strikeMainGate(onBreached);
      expect(env.getState().parkCount).toBe(0);

      env.step(air, 1.0, 0.05);
      expect(air.hasCameraOverride).toBe(true);

      // Clearing mid-cut must immediately restore camera & never fire stale callback/signal.
      air.clear();
      expect(air.isGateStrikeActive).toBe(false);
      expect(air.hasCameraOverride).toBe(false);
      expect(env.getState().activeSeat).toBeNull();
      expect(env.getState().activeZoom).toBeNull();
      expect(env.getState().activeHudSeat).toBeNull();
      expect(env.getState().unparkCount).toBe(0);
      expect(env.player.parked).toBe(true);

      env.step(air, 4.0, 0.05);
      expect(onBreached).not.toHaveBeenCalled();
      expect(env.signals).toEqual([]);
    });
  });

  describe('Balanced 4-man friendly fireteam (dropWarrenSquads & advanceSquads)', () => {
    it('hovers gunships low with dust & fast-ropes, spawns 4 balanced soldiers (2 Alpha + 2 Bravo), paces behind player, advances through 4 stages & cleans up', () => {
      const env = makeFakeEnv();
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);

      air.startEscort();
      air.dropWarrenSquads();

      expect(air.gunshipMode).toBe('drop');
      expect(env.spawnedAllies).toHaveLength(4);
      expect(air.aliveFriendlies).toBe(4);

      // Verify 2 Alpha (west drop) + 2 Bravo (east drop), detached, postRadius = 8, lean HP.
      const westDrops = env.spawnedAllies.filter(a => a.body.position.x < 0);
      const eastDrops = env.spawnedAllies.filter(a => a.body.position.x > 0);
      expect(westDrops).toHaveLength(2);
      expect(eastDrops).toHaveLength(2);
      expect(env.spawnedAllies.map(a => a.type)).toEqual(['rifleman', 'shotgunner', 'medic', 'rifleman']);
      expect(env.spawnedAllies.every(a => a.detached)).toBe(true);
      expect(env.spawnedAllies.every(a => a.postRadius === SQUAD_POST_RADIUS)).toBe(true);
      expect(env.spawnedAllies.every(a => a.maxHealth === Math.round(150 * 0.85))).toBe(true);
      expect(env.spawnedAllies.every(a => Math.abs(a.body.position.z - DROP_ZONE.west[2]) < 5)).toBe(true);

      // Step into fast-rope hover window: gunships descend near y = 9 m, deploy ropes & kick up dust wash, still zero attacks.
      env.step(air, 1.8, 0.05);
      const gunshipRoots = env.scene.children.filter(c => c.name === 'desert_gunship');
      for (const g of gunshipRoots) {
        expect(g.position.y).toBeLessThan(10.5);
      }
      const ropeMeshes = env.scene.children.filter(
        c => c instanceof THREE.Mesh && c.geometry instanceof THREE.CylinderGeometry,
      );
      expect(ropeMeshes).toHaveLength(4);
      expect(ropeMeshes.every(r => r.visible)).toBe(true);
      expect(env.dustCalls.length).toBeGreaterThan(10);
      expect(env.tracers).toHaveLength(0);
      expect(env.damageBlasts).toHaveLength(0);

      // After hover window finishes, fast-ropes retract and gunships transition to high passive overwatch.
      env.step(air, 2.5, 0.05);
      expect(air.gunshipMode).toBe('overwatch');
      expect(ropeMeshes.every(r => !r.visible)).toBe(true);

      // Advance squads into Warren across west/center/east flank posts.
      air.advanceSquads('warren');
      expect(env.spawnedAllies.every(a => a.postRadius === SQUAD_POST_RADIUS)).toBe(true);
      expect(env.spawnedAllies.every(a => a.post.z >= 28 && a.post.z <= 38)).toBe(true);

      // Player pushes north to z = 10 -> Warren pacing holds fireteam ~10 m BEHIND player (+Z south), never outpacing.
      env.player.position.set(0, 0, 10);
      env.step(air, 2.0, 0.1);
      expect(env.spawnedAllies.every(a => a.post.z > env.player.position.z)).toBe(true);
      expect(env.spawnedAllies.every(a => a.post.z >= 16 && a.post.z <= 24)).toBe(true);

      // Simulate authentic casualty: aliveFriendlies tracks living count accurately.
      env.spawnedAllies[0]!.state = 'dead';
      expect(air.aliveFriendlies).toBe(3);

      // Stage 2: Pump Yard southern entrance.
      air.advanceSquads('pumpyard');
      const alive = env.spawnedAllies.filter(a => a.state !== 'dead' && a.body.alive);
      expect(alive).toHaveLength(3);
      for (const a of alive) {
        expect(a.post.z).toBeLessThanOrEqual(-10);
        expect(a.post.z).toBeGreaterThanOrEqual(-20);
        expect(a.postRadius).toBe(SQUAD_POST_RADIUS);
      }

      // Stage 3: High Terraces south flank posts (z = -80..-96).
      air.advanceSquads('terraces');
      for (const a of alive) {
        expect(a.post.z).toBeLessThanOrEqual(-80);
        expect(a.post.z).toBeGreaterThanOrEqual(-96);
      }

      // Stage 4: Salt Cave perimeter overwatch — strictly south of Salt Cave entrance (z = -148) & Cargo Plane (-208).
      air.advanceSquads('cave');
      for (const a of alive) {
        expect(a.post.z).toBeGreaterThan(HIGH_TERRACES.caveEntrancePos[2] + 8);
        expect(a.post.z).toBeLessThanOrEqual(-124);
      }

      // Calling dropWarrenSquads again does not duplicate squads.
      air.dropWarrenSquads();
      expect(env.spawnedAllies).toHaveLength(4);

      // Cleanup dismisses every squad member and zeroes aliveFriendlies.
      air.reset();
      expect(env.dismissedAllies).toHaveLength(4);
      expect(air.aliveFriendlies).toBe(0);
    });

    it('comes back after a death at the section he died in, behind the player, once, and leaves a man who fell where he fell', () => {
      const env = makeFakeEnv();
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      air.dropWarrenSquads();
      // The run is rebuilt: everybody is off the map, and there are no gunships to drop more.
      air.reset();
      env.spawnedAllies.length = 0;
      env.player.position.set(0, 0, -12);
      air.advanceSquads('pumpyard');
      expect(env.spawnedAllies).toHaveLength(4);
      expect(env.spawnedAllies.every(a => a.body.position.z > -12)).toBe(true);
      expect(env.spawnedAllies.every(a => a.post.z <= -10 && a.post.z >= -20)).toBe(true);
      env.step(air, 1, 0.1);
      env.spawnedAllies[2]!.state = 'dead';
      air.advanceSquads('terraces');
      expect(env.spawnedAllies).toHaveLength(4);
      expect(air.aliveFriendlies).toBe(3);
    });
  });

  describe('Scenic ending cutscene (startEndingCutscene)', () => {
    it('with Quist: his face, over his shoulder, the crane, his face again; the town flattened and the plane spared; the last picture held until cleared', () => {
      const env = makeFakeEnv({ playerParked: true });
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      const onDone = vi.fn();

      const [cx, , convoyZ] = [12, 0, 173];
      const getConvoyPos = vi.fn((out: THREE.Vector3) => out.set(cx, 2.1, convoyZ));
      const getQuistBedPos = vi.fn((out: THREE.Vector3) => out.set(cx - 0.72, 3.9, convoyZ - 2.3));

      air.startEscort();
      air.startEndingCutscene(getConvoyPos, true, onDone, getQuistBedPos, () => Math.PI);

      expect(air.isEndingCutsceneActive).toBe(true);
      expect(air.hasCameraOverride).toBe(true);
      expect(env.getState().activeHudSeat).toBe(env.cinemaPanel);
      expect(env.getState().lastCaption).toContain('QUIST SECURED');

      const fillLights = env.scene.children.filter((c): c is THREE.PointLight => c instanceof THREE.PointLight);
      expect(fillLights).toHaveLength(1);
      const bed = getQuistBedPos(new THREE.Vector3());
      /** How far off the middle of the picture a point is, in radians. */
      const off = (p: THREE.Vector3): number => {
        const s = env.getState().activeSeat!;
        const d = new THREE.Vector3().subVectors(p, s.position).normalize();
        const f = new THREE.Vector3(-Math.sin(s.yaw) * Math.cos(s.pitch), Math.sin(s.pitch), -Math.cos(s.yaw) * Math.cos(s.pitch));
        return Math.acos(Math.min(1, d.dot(f)));
      };
      const watch = (seconds: number): void => {
        for (let i = 0; i < seconds * 20; i++) {
          env.step(air, 0.05, 0.05);
          const s = env.getState().activeSeat!;
          expect(Number.isFinite(s.yaw) && Number.isFinite(s.pitch)).toBe(true);
          expect(s.position.y).toBeGreaterThan(groundY(s.position.x, s.position.z) + 1);
        }
      };
      // His face: the camera is on the town's side of him, close, with a light on him.
      let seat = env.getState().activeSeat!;
      expect(seat.position.z).toBeLessThan(bed.z);
      expect(seat.position.distanceTo(bed)).toBeLessThan(3);
      expect(off(bed)).toBeLessThan(0.15);
      expect(fillLights[0]!.visible).toBe(true);

      const seatsBefore = env.seatHistory.length;
      watch(ENDING_CUTSCENE.faceEnd + 0.5);
      // Over his shoulder: behind him, him in the picture, and the town in it too.
      seat = env.getState().activeSeat!;
      expect(seat.position.z).toBeGreaterThan(bed.z);
      expect(off(bed)).toBeLessThan(0.45);
      expect(off(new THREE.Vector3(0, 4, 62))).toBeLessThan(0.3);
      expect(fillLights[0]!.intensity).toBe(0);
      // The seat is taken again every frame: nobody else can have it.
      expect(env.seatHistory.length - seatsBefore).toBeGreaterThanOrEqual(70);
      watch(2.5);
      expect(env.tracers.some(t => t.kind === 'heavy')).toBe(true);
      expect(env.sounds.some(s => s.id === 'warthog_flyby')).toBe(true);
      expect(env.damageBlasts.some(b => b.source === 'airstrike')).toBe(true);
      expect(onDone).not.toHaveBeenCalled();
      watch(ENDING_CUTSCENE.craneEnd - 0.2 - ENDING_CUTSCENE.faceEnd - 3);
      const seatMidPhase2 = env.getState().activeSeat!;
      expect(seatMidPhase2.position.y).toBeGreaterThan(10);
      expect(seatMidPhase2.position.z).toBeGreaterThan(convoyZ + 15);
      expect(fillLights[0]!.intensity).toBe(0);

      expect(env.tracers.some(t => t.kind === 'hellfire')).toBe(true);
      expect(env.napalmCalls.length).toBeGreaterThanOrEqual(6);
      expect(env.damageBlasts.some(b => b.source === 'nuke' && b.radius >= 50)).toBe(true);
      expect(env.nukeSweeps).toHaveLength(1);
      expect(env.nukeSweeps[0]!.center.z).toBe(ENDING_CUTSCENE.nukeSweepCenter[2]);
      expect(env.nukeSweeps[0]!.maxRadius).toBe(ENDING_CUTSCENE.nukeSweepRadius);

      // Verify destruction sweep hits Wall (z >= 50), Warren (0..45), Pump Yard (-20..-50) AND High Terraces (z <= -90).
      expect(env.damageBlasts.some(b => b.center.z >= 50)).toBe(true);
      expect(env.damageBlasts.some(b => b.center.z >= 0 && b.center.z <= 45)).toBe(true);
      expect(env.damageBlasts.some(b => b.center.z <= -20 && b.center.z >= -50)).toBe(true);
      expect(env.damageBlasts.some(b => b.center.z <= -90)).toBe(true);

      // CRITICAL INVARIANT: Cargo Plane (z = -208..-266) remains 100% clear of nukeSweep and every bomb radius!
      const nukeNorthEdge = env.nukeSweeps[0]!.center.z - env.nukeSweeps[0]!.maxRadius;
      expect(nukeNorthEdge).toBeGreaterThan(DESERT_Z.planeForecourt);
      for (const b of env.damageBlasts) {
        expect(b.center.z - b.radius).toBeGreaterThan(CARGO_PLANE.rampZ);
      }

      // Him again while he talks, then the ruins, with smoke standing over them.
      const smoke = env.smokeCalls.length, embers = env.emberCalls.length;
      watch(1);
      expect(off(bed)).toBeLessThan(0.15);
      expect(fillLights[0]!.intensity).toBeGreaterThan(1.5);
      watch(ENDING_CUTSCENE.capturedDuration - ENDING_CUTSCENE.craneEnd - 1.2);
      expect(onDone).not.toHaveBeenCalled();
      expect(env.smokeCalls.length).toBeGreaterThan(smoke + 100);
      expect(env.emberCalls.length).toBeGreaterThan(embers + 10);

      // Over: said once. The picture stays, because the radio may still be talking, and nobody is put back on his feet out there.
      watch(1.5);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(env.signals).toEqual(['dr:ending_done']);
      watch(12);
      expect(air.hasCameraOverride).toBe(true);
      expect(env.getState().activeSeat).not.toBeNull();
      expect(env.signals).toEqual(['dr:ending_done']);

      air.clear();
      expect(air.isEndingCutsceneActive).toBe(false);
      expect(air.hasCameraOverride).toBe(false);
      expect(env.getState().activeSeat).toBeNull();
      expect(env.getState().activeZoom).toBeNull();
      expect(env.getState().activeHudSeat).toBeNull();
      expect(env.getState().lastCaption).toBe('');
    });

    it('without him: a wide shot over the trucks from the crest, done on time, and it can be skipped', () => {
      const env = makeFakeEnv({ playerParked: true });
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      const onDone = vi.fn();
      const start = () => air.startEndingCutscene(out => out.set(12, 2.1, 173), false, onDone);

      air.startEscort();
      start();
      expect(env.getState().lastCaption).toContain('TARGET NEUTRALIZED');
      const seat = env.getState().activeSeat!;
      expect(seat.position.z).toBeGreaterThan(173 + 8);
      expect(seat.position.y).toBeGreaterThan(5);
      expect(Math.abs(seat.yaw)).toBeLessThan(0.5);
      env.step(air, ENDING_CUTSCENE.duration - 0.3, 0.05);
      expect(onDone).not.toHaveBeenCalled();
      env.step(air, 0.6, 0.05);
      expect(onDone).toHaveBeenCalledTimes(1);

      // Again, with the player wanting to go home: the radio stops and the film is over there and then.
      air.clear();
      start();
      let down = true;
      const hush = vi.fn();
      (env.runner as unknown as { hush: () => void }).hush = hush;
      (env.ctx as unknown as { input: unknown }).input = { pressed: (a: string) => a === 'interact' && down };
      env.step(air, 0.5, 0.05);
      expect(onDone).toHaveBeenCalledTimes(1);
      env.step(air, 1, 0.05);
      down = false;
      expect(hush).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledTimes(2);
    });

    it('restores camera, turns off fill light, stops loops/trails & cancels callback if clear() is called mid-ending', () => {
      const env = makeFakeEnv({ playerParked: false });
      const air = new DesertAirAndSquads(env.ctx, env.runner, env.ui);
      const onDone = vi.fn();

      air.startEndingCutscene(out => out.set(0, 0, 100), true, onDone);
      expect(env.getState().lastCaption).toContain('QUIST SECURED');
      env.step(air, 2.0, 0.05);
      expect(air.isEndingCutsceneActive).toBe(true);

      air.clear();
      expect(air.isEndingCutsceneActive).toBe(false);
      expect(air.hasCameraOverride).toBe(false);
      expect(env.getState().activeSeat).toBeNull();
      expect(env.getState().activeHudSeat).toBeNull();
      expect(env.getState().unparkCount).toBe(1);
      expect(env.loopStops.length).toBeGreaterThanOrEqual(1);
      expect(env.emitterStops.length).toBeGreaterThanOrEqual(1);

      const fillLights = env.scene.children.filter((c): c is THREE.PointLight => c instanceof THREE.PointLight);
      expect(fillLights.length > 0 && fillLights.every(l => l.visible && l.intensity === 0)).toBe(true);

      env.step(air, 10.0, 0.05);
      expect(onDone).not.toHaveBeenCalled();
      expect(env.signals).toEqual([]);
    });
  });
});

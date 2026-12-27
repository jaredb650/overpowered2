import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { lookup } from '../../audio/catalog';
import type { Ctx, DamageInfo, PlayerDamage, SeatView } from '../../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../../core/gameplay';
import type { ExtraTarget } from '../../enemies/vehicles';
import { groundY } from '../../world/map/desert/land';
import { CARGO_PLANE, CONVOY_PATHS, DESERT_Z, SIDE_GATES } from '../../world/map/desert/plan';
import type { CampaignHud } from '../hud';
import type { MissionRunner } from '../runner';
import { APPROACH_EVENTS, CHASE_EVENTS, DESERT_CONVOY_CONSTANTS, DesertConvoy, MK19, SplinePath } from './convoy';
import { CHASE_ROUTE, chaseRoom, steerClear } from './route';

interface FakeCollider {
  handle: number;
  translation: THREE.Vector3;
  setTranslation(t: { x: number; y: number; z: number }): void;
  setRotation(r: { x: number; y: number; z: number; w: number }): void;
}

interface MockEnemy {
  id: string;
  alive: boolean;
  hp: number;
  position: THREE.Vector3;
  center: THREE.Vector3;
}

function createMockEnv(opts?: {
  guest?: boolean;
  worldHitPoint?: THREE.Vector3 | null;
  worldHitCollider?: FakeCollider | null;
}) {
  const scene = new THREE.Scene();
  const downActions = new Set<string>();
  const pressedActions = new Set<string>();
  let lookX = 0;
  let lookY = 0;
  const frameLook = { x: 0, y: 0 };

  const signals: string[] = [];
  const playedSounds: string[] = [];
  const startedLoops: string[] = [];
  const stoppedLoops: string[] = [];
  const feeds: string[] = [];
  const hitMarkers: string[] = [];
  const explosions: { pos: THREE.Vector3; radius: number; kind?: string }[] = [];
  const tracers: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[] = [];
  const dustCalls: THREE.Vector3[] = [];
  const smokeCalls: THREE.Vector3[] = [];
  const gibBursts: THREE.Vector3[] = [];
  const bloodHits: THREE.Vector3[] = [];
  const bloodMists: THREE.Vector3[] = [];
  const explodeCalls: { pos: THREE.Vector3; spec: ExplosionSpec }[] = [];
  const blastCalls: { center: THREE.Vector3; radius: number; amount: number; source: string }[] = [];
  const damageColliderCalls: { collider: unknown; amount: number; source: string }[] = [];
  const ramCalls: { collider: unknown; ramClass: string; speed: number }[] = [];
  const progressionAwards: { points: number; label: string }[] = [];
  const emittedEvents: { event: string; payload: unknown }[] = [];
  const promptsShown: { text: string; key: string }[] = [];
  const mockEnemies: MockEnemy[] = [];
  const enemyDamages: { enemy: MockEnemy; info: DamageInfo }[] = [];
  let promptCleared = 0;
  let hintCleared = 0;

  let seat: SeatView | null = null;
  const setSeatCalls: (SeatView | null)[] = [];
  let zoomFov: number | null = null;
  let holstered = false;
  let parked = false;
  let parkedExposed = false;
  let unparkCalls = 0;
  const teleportCalls: { pos: THREE.Vector3; yaw: number }[] = [];
  let playerHealth = 100;
  const playerDamageTaken: PlayerDamage[] = [];

  let nextColliderHandle = 100;
  const liveColliders = new Set<number>();
  const registeredExtraTargets = new Set<ExtraTarget>();

  const player = {
    position: new THREE.Vector3(0, 0, DESERT_Z.approachStart),
    eye: new THREE.Vector3(0, 1.65, DESERT_Z.approachStart),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    yaw: 0,
    pitch: 0,
    health: 100,
    maxHealth: 100,
    armor: 0,
    alive: true,
    sensitivity: 0.0025,
    invertY: false,
    lookScale: 1,
    get parked() {
      return parked;
    },
    interceptor: null as ((d: PlayerDamage) => boolean) | null,
    park(feet: THREE.Vector3, exposed = false) {
      parked = true;
      parkedExposed = exposed;
      player.position.copy(feet);
    },
    unpark(_grace: number) {
      parked = false;
      parkedExposed = false;
      unparkCalls++;
    },
    carry(feet: THREE.Vector3) {
      if (parked) player.position.copy(feet);
    },
    teleport(pos: THREE.Vector3, yaw?: number) {
      player.position.copy(pos);
      if (yaw !== undefined) player.yaw = yaw;
      teleportCalls.push({ pos: pos.clone(), yaw: yaw ?? 0 });
    },
    takeDamage(dmg: PlayerDamage) {
      if (parked && !parkedExposed) return;
      if (player.interceptor?.(dmg)) return;
      playerDamageTaken.push(dmg);
      playerHealth = Math.max(0, playerHealth - dmg.amount);
      player.health = playerHealth;
      if (playerHealth <= 0) player.alive = false;
    },
  };

  let worldHitPoint: THREE.Vector3 | null = opts?.worldHitPoint ?? null;
  let worldHitCollider: FakeCollider | null = opts?.worldHitCollider ?? null;

  const ctx = {
    render: {
      scene,
      materials: {
        patch: <T extends THREE.MeshStandardMaterial>(m: T) => m,
      },
      lights: {
        flash: vi.fn(),
      },
      post: {
        flash: vi.fn(),
        damageDirection: vi.fn(),
      },
    },
    camera: {
      setSeat(v: SeatView | null) {
        seat = v;
        setSeatCalls.push(v);
      },
      syncSeat: vi.fn(),
      setZoom(fov: number | null) {
        zoomFov = fov;
      },
      kick: vi.fn(),
      addTrauma: vi.fn(),
    },
    input: {
      isDown: (a: string) => downActions.has(a),
      pressed: (a: string) => pressedActions.has(a),
      released: () => false,
      labelFor: () => 'E',
      frameLook,
      consumeLook() {
        const out = { x: lookX, y: lookY };
        frameLook.x = lookX;
        frameLook.y = lookY;
        lookX = 0;
        lookY = 0;
        return out;
      },
      simulateLook(dx: number, dy: number) {
        lookX += dx;
        lookY += dy;
      },
    },
    player,
    weapons: {
      setHolstered(h: boolean) {
        holstered = h;
      },
    },
    combat: {
      explode(pos: THREE.Vector3, spec: ExplosionSpec) {
        explodeCalls.push({ pos: pos.clone(), spec: { ...spec } });
        for (const t of registeredExtraTargets) {
          t.blast(pos, spec);
        }
        for (const e of mockEnemies) {
          if (!e.alive) continue;
          const d = e.center.distanceTo(pos);
          if (d <= spec.radius) {
            const info: DamageInfo = {
              amount: spec.damage,
              type: 'explosive',
              source: spec.source,
              point: e.center.clone(),
              dir: e.center.clone().sub(pos).normalize(),
              force: 24,
              gib: true,
            };
            enemyDamages.push({ enemy: e, info });
            e.hp = Math.max(0, e.hp - spec.damage);
            if (e.hp <= 0) e.alive = false;
          }
        }
      },
    },
    world: {
      objects: {
        damageExplosive: vi.fn(),
        tryVehicleRam(collider: unknown, ramClass: string, speed: number) {
          ramCalls.push({ collider, ramClass, speed });
          return { hit: true, breached: true, speedRetain: 0.92 };
        },
        destruction: {
          blast(center: THREE.Vector3, radius: number, amount: number, source: string) {
            blastCalls.push({ center: center.clone(), radius, amount, source });
          },
          damageCollider(collider: unknown, amount: number, source: string) {
            damageColliderCalls.push({ collider, amount, source });
            return true;
          },
        },
      },
    },
    physics: {
      raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
        if (!worldHitPoint) return null;
        // Treat worldHitPoint as a vertical wall plane at z = worldHitPoint.z when firing toward it
        if (Math.abs(dir.z) > 1e-5) {
          const t = (worldHitPoint.z - origin.z) / dir.z;
          if (t >= 0 && t <= maxDist) {
            return {
              point: new THREE.Vector3(
                origin.x + dir.x * t,
                origin.y + dir.y * t,
                worldHitPoint.z,
              ),
              normal: new THREE.Vector3(0, 0, dir.z < 0 ? 1 : -1),
              distance: t,
              collider: worldHitCollider ?? undefined,
            };
          }
        }
        const dist = origin.distanceTo(worldHitPoint);
        if (dist <= maxDist) {
          return {
            point: worldHitPoint.clone(),
            normal: new THREE.Vector3(0, 0, 1),
            distance: dist,
            collider: worldHitCollider ?? undefined,
          };
        }
        return null;
      },
      addStaticBox(pos: THREE.Vector3) {
        const handle = nextColliderHandle++;
        liveColliders.add(handle);
        const col: FakeCollider = {
          handle,
          translation: pos.clone(),
          setTranslation(t) {
            col.translation.set(t.x, t.y, t.z);
          },
          setRotation() {},
        };
        return col;
      },
      world: {
        removeCollider(col: FakeCollider) {
          liveColliders.delete(col.handle);
        },
      },
    },
    enemies: {
      get alive() {
        return mockEnemies as unknown as EnemyInstance[];
      },
      applyDamage(enemy: EnemyInstance, info: DamageInfo) {
        const me = enemy as unknown as MockEnemy;
        enemyDamages.push({ enemy: me, info });
        me.hp = Math.max(0, me.hp - info.amount);
        if (me.hp <= 0) me.alive = false;
        return { dealt: info.amount, killed: !me.alive, headshot: false, severed: [], blocked: false };
      },
      vehicles: {
        addExtra(t: ExtraTarget) {
          registeredExtraTargets.add(t);
        },
        removeExtra(t: ExtraTarget) {
          registeredExtraTargets.delete(t);
        },
      },
    },
    fx: {
      muzzleFlash: vi.fn(),
      tracer: (from: THREE.Vector3, to: THREE.Vector3, kind: string) => {
        tracers.push({ from: from.clone(), to: to.clone(), kind });
      },
      shellCasing: vi.fn(),
      explosion: (pos: THREE.Vector3, eOpts: { radius: number; kind?: string }) => {
        explosions.push({ pos: pos.clone(), radius: eOpts.radius, kind: eOpts.kind });
      },
      sparks: vi.fn(),
      smoke: (pos: THREE.Vector3) => {
        smokeCalls.push(pos.clone());
      },
      dust: (pos: THREE.Vector3) => {
        dustCalls.push(pos.clone());
      },
      gibBurst: (pos: THREE.Vector3) => {
        gibBursts.push(pos.clone());
      },
      bloodHit: (pos: THREE.Vector3) => {
        bloodHits.push(pos.clone());
      },
      bloodMist: (pos: THREE.Vector3) => {
        bloodMists.push(pos.clone());
      },
      chips: vi.fn(),
      embers: vi.fn(),
    },
    audio: {
      play: (id: string) => {
        playedSounds.push(id);
      },
      startLoop: (id: string) => {
        startedLoops.push(id);
        let alive = true;
        return {
          get alive() {
            return alive;
          },
          setVolume: vi.fn(),
          setPitch: vi.fn(),
          setPosition: vi.fn(),
          stop: () => {
            if (!alive) return;
            alive = false;
            stoppedLoops.push(id);
          },
        };
      },
    },
    hud: {
      feed: (text: string) => {
        feeds.push(text);
      },
      hitMarker: (kind: string) => {
        hitMarkers.push(kind);
      },
      follow: (_pos: THREE.Vector3, text: string) => {
        promptsShown.push({ text, key: 'E' });
        return () => {
          promptCleared++;
        };
      },
    },
    progression: {
      award: (points: number, label: string) => {
        progressionAwards.push({ points, label });
      },
    },
    events: {
      emit: (event: string, payload: unknown) => {
        emittedEvents.push({ event, payload });
      },
    },
    coop: opts?.guest ? { world: {}, hosting: false } : undefined,
  } as unknown as Ctx;

  const runner = {
    signal: (name: string) => {
      signals.push(name);
    },
  } as unknown as MissionRunner;

  const ui = {
    hint: (text: string) => {
      promptsShown.push({ text, key: 'E' });
    },
    clearHint: () => {
      hintCleared++;
    },
  } as unknown as CampaignHud;

  const step = (convoy: DesertConvoy, seconds: number, dt = 1 / 60) => {
    const steps = Math.max(1, Math.round(seconds / dt));
    for (let i = 0; i < steps; i++) {
      convoy.update(dt);
      pressedActions.clear();
    }
  };

  return {
    ctx,
    runner,
    ui,
    scene,
    player,
    downActions,
    pressedActions,
    signals,
    playedSounds,
    startedLoops,
    stoppedLoops,
    feeds,
    hitMarkers,
    explosions,
    tracers,
    dustCalls,
    smokeCalls,
    gibBursts,
    bloodHits,
    bloodMists,
    explodeCalls,
    blastCalls,
    damageColliderCalls,
    ramCalls,
    progressionAwards,
    emittedEvents,
    promptsShown,
    mockEnemies,
    enemyDamages,
    liveColliders,
    registeredExtraTargets,
    teleportCalls,
    playerDamageTaken,
    setSeatCalls,
    step,
    setWorldHit(pt: THREE.Vector3 | null, col: FakeCollider | null = null) {
      worldHitPoint = pt;
      worldHitCollider = col;
    },
    get seat() {
      return seat;
    },
    get zoomFov() {
      return zoomFov;
    },
    get holstered() {
      return holstered;
    },
    get parked() {
      return parked;
    },
    get unparkCalls() {
      return unparkCalls;
    },
    get promptCleared() {
      return promptCleared;
    },
    get hintCleared() {
      return hintCleared;
    },
  };
}

describe('SplinePath helper', () => {
  it('samples open and closed splines smoothly without NaN', () => {
    const open = new SplinePath(CONVOY_PATHS.approach, false);
    expect(open.length).toBeGreaterThan(120);
    const pStart = new THREE.Vector3();
    const tStart = new THREE.Vector3();
    open.sample(0, pStart, tStart);
    expect(pStart.z).toBeCloseTo(DESERT_Z.approachStart, 1);
    expect(tStart.z).toBeLessThan(-0.5);

    const pEnd = new THREE.Vector3();
    open.sample(open.length + 50, pEnd, tStart);
    expect(pEnd.z).toBeCloseTo(84, 1);

    const closed = new SplinePath(CONVOY_PATHS.wallLoop, true);
    expect(closed.length).toBeGreaterThan(80);
    const p0 = new THREE.Vector3();
    const pWrap = new THREE.Vector3();
    closed.sample(0, p0, tStart);
    closed.sample(closed.length, pWrap, tStart);
    expect(p0.distanceTo(pWrap)).toBeLessThan(0.05);

    const exfil = new SplinePath(CHASE_ROUTE, false);
    expect(exfil.length).toBeGreaterThan(900);
    const exStart = new THREE.Vector3();
    const exEnd = new THREE.Vector3();
    exfil.sample(0, exStart, tStart);
    exfil.sample(exfil.length, exEnd, tStart);
    expect(exStart.z).toBeCloseTo(CONVOY_PATHS.exfil[0]![2], 1);
    expect(exEnd.z).toBeGreaterThan(DESERT_Z.needle + 30);
  });
});

describe('DesertConvoy — 3-truck formation & Approach', () => {
  it('spawns 3 ally trucks in formation, mounts Mk 19 turret, drives the Approach from z=400 to z=84 in 25 to 35 s, and signals dr:approach_done', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();

    expect(convoy.phase).toBe('approach');
    expect(convoy.isPlayerBoarded()).toBe(true);
    expect(convoy.trucks).toHaveLength(3);
    expect(env.seat).not.toBeNull();
    expect(env.holstered).toBe(true);
    expect(env.parked).toBe(true);
    expect(env.player.interceptor).not.toBeNull();
    expect(env.startedLoops).toContain('truck_engine_loop');
    expect(convoy.quistVisible).toBe(false);
    expect(MK19.name).toBe('mk19-40mm');

    // Check 3-truck formation offsets around middle truck at the start line
    const midPos = convoy.getTruckPosition(new THREE.Vector3());
    expect(midPos.z).toBeCloseTo(DESERT_Z.approachStart, 1);

    const lead = convoy.trucks.find(t => t.role === 'lead')!;
    const rear = convoy.trucks.find(t => t.role === 'rear')!;
    expect(lead.position.x).toBeLessThan(midPos.x - 5);
    expect(lead.position.z).toBeLessThan(midPos.z - 5);
    expect(rear.position.x).toBeGreaterThan(midPos.x + 5);
    expect(rear.position.z).toBeGreaterThan(midPos.z + 5);

    const initialWheelRot = convoy.trucks[1]!.wheels[0]!.rotation.x;

    env.step(convoy, 24);
    expect(env.signals).not.toContain('dr:approach_done');
    env.step(convoy, 11);

    const endPos = convoy.getTruckPosition(new THREE.Vector3());
    expect(endPos.z).toBeLessThanOrEqual(86);
    expect(env.signals).toContain('dr:approach_done');
    expect(env.signals.filter(s => s === 'dr:approach_done')).toHaveLength(1);
    expect(convoy.trucks[1]!.wheels[0]!.rotation.x).not.toBe(initialWheelRot);
    expect(env.smokeCalls.length).toBeGreaterThan(0);

    convoy.clear();
  });

  it('ally flank gunners fire tracers at bandits without kill-stealing', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.spawnBanditWave('approach', 2);
    expect(convoy.bandits.length).toBe(2);

    // Drop bandit HP near death — ally gunners should chip but never steal the final kill
    const target = convoy.bandits[0]!;
    target.hp = 8;
    const mid = convoy.getTruckPosition(new THREE.Vector3());
    target.position.set(mid.x - 18, 0, mid.z - 12);

    env.step(convoy, 5);

    expect(env.tracers.some(t => t.kind === 'heavy')).toBe(true);
    expect(target.alive).toBe(true);
    expect(target.hp).toBeGreaterThanOrEqual(1);
    expect(convoy.banditVehiclesDestroyed).toBe(0);

    convoy.clear();
  });
});

describe('DesertConvoy — WallLoop & Gate Dismount', () => {
  it('loops smoothly along wallLoop indefinitely until dismountAtGate and signals dr:wall_loop_ready after first pass', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.startWallLoop();

    expect(convoy.phase).toBe('wallLoop');
    expect(convoy.isPlayerBoarded()).toBe(true);

    const posSamples: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      env.step(convoy, 5);
      posSamples.push(convoy.getTruckPosition(new THREE.Vector3()));
    }

    expect(env.signals).toContain('dr:wall_loop_ready');
    expect(env.signals.filter(s => s === 'dr:wall_loop_ready')).toHaveLength(1);
    expect(convoy.wallLoopPasses).toBeGreaterThanOrEqual(1);
    expect(convoy.phase).toBe('wallLoop');
    expect(posSamples[7]!.distanceTo(posSamples[8]!)).toBeGreaterThan(2);

    convoy.clear();
  });

  it('signals dr:wall_loop_ready early when player pounds the outer wall with LMB .50 HMG (source: jackal_hmg) and Hold-R 40mm AGL grenades (source: mgl)', () => {
    const fakeWallCol: FakeCollider = {
      handle: 777,
      translation: new THREE.Vector3(0, 2, DESERT_Z.wallLine),
      setTranslation() {},
      setRotation() {},
    };
    const env = createMockEnv({
      worldHitPoint: new THREE.Vector3(0, 2.5, DESERT_Z.wallLine),
      worldHitCollider: fakeWallCol,
    });
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.startWallLoop();

    // Fire LMB .50 HMG while zooming with RMB (`aim`)
    env.downActions.add('aim');
    env.downActions.add('fire');
    env.step(convoy, 1.0);
    expect(convoy.zoomed).toBe(true);
    expect(env.zoomFov).toBeLessThan(DESERT_CONVOY_CONSTANTS.turretFov - 10);
    env.downActions.delete('fire');

    // Hold R (>= 0.35s) to switch from .50 HMG to 40mm Smart-AGL, then fire LMB grenades
    env.downActions.add('reload');
    env.step(convoy, DESERT_CONVOY_CONSTANTS.holdRSeconds + 0.05);
    env.downActions.delete('reload');
    expect(convoy.weaponMode).toBe('agl');

    env.downActions.add('fire');
    env.step(convoy, 1.5);
    env.downActions.delete('aim');
    env.downActions.delete('fire');
    // Allow final in-flight grenades to reach the wall
    env.step(convoy, 0.5);

    expect(env.signals).toContain('dr:wall_loop_ready');
    expect(convoy.wallLoopHitScore).toBeGreaterThanOrEqual(DESERT_CONVOY_CONSTANTS.wallLoopReadyHits);
    expect(env.explodeCalls.length).toBeGreaterThan(0);
    expect(env.explodeCalls[0]!.spec.source).toBe('mgl');
    expect(env.explodeCalls[0]!.spec.kind).toBe('grenade');
    expect(env.explodeCalls[0]!.spec.damage).toBe(DESERT_CONVOY_CONSTANTS.turretDamage);
    expect(env.explodeCalls[0]!.spec.radius).toBe(DESERT_CONVOY_CONSTANTS.grenadeBlastRadius);
    expect(env.blastCalls.some(c => c.source === 'mgl' && c.amount === DESERT_CONVOY_CONSTANTS.grenadeStructDamage)).toBe(true);
    expect(env.damageColliderCalls.some(c => c.source === 'mgl')).toBe(true);
    expect(env.damageColliderCalls.some(c => c.source === 'jackal_hmg')).toBe(true);

    convoy.clear();
  });

  it('a checkpoint at the wall starts with the trucks at the wall, on the ground, whole; the last surge does not stop until the gate goes', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startWallLoop();
    for (let i = 0; i < 40; i++) {
      env.step(convoy, 0.1);
      for (const t of convoy.trucks) {
        expect(t.position.y).toBe(0);
        expect(t.position.z).toBeLessThan(100);
      }
    }
    convoy.surge(2);
    let quiet = 0, longest = 0;
    for (let t = 0; t < 40; t += 0.25) {
      env.step(convoy, 0.25);
      for (const b of [...convoy.bandits]) if (b.age > 3) convoy.damageBandit(b, 999);
      quiet = convoy.bandits.length ? 0 : quiet + 0.25;
      longest = Math.max(longest, quiet);
    }
    expect(longest).toBeLessThan(3.5);
    expect(convoy.banditVehiclesDestroyed).toBeGreaterThan(10);
    convoy.dismountAtGate();
    expect(convoy.bandits).toHaveLength(0);
    convoy.clear();
  });

  it('dismountAtGate parks trucks at z≈74, teleports player to (0,0,68) yaw 0, and cleanly releases all overrides', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    expect(env.zoomFov).toBe(DESERT_CONVOY_CONSTANTS.turretFov);

    convoy.dismountAtGate();

    expect(convoy.phase).toBe('parkedGate');
    expect(convoy.isPlayerBoarded()).toBe(false);
    expect(env.seat).toBeNull();
    expect(env.zoomFov).toBeNull();
    expect(env.holstered).toBe(false);
    expect(env.parked).toBe(false);
    expect(env.player.interceptor).toBeNull();
    expect(env.unparkCalls).toBeGreaterThanOrEqual(1);
    expect(env.stoppedLoops).toContain('truck_engine_loop');

    const truckPos = convoy.getTruckPosition(new THREE.Vector3());
    expect(truckPos.z).toBeCloseTo(DESERT_CONVOY_CONSTANTS.gateParkZ, 1);

    expect(env.teleportCalls.length).toBeGreaterThanOrEqual(1);
    const lastTp = env.teleportCalls[env.teleportCalls.length - 1]!;
    expect(lastTp.pos.x).toBeCloseTo(0, 2);
    expect(lastTp.pos.y).toBeCloseTo(0, 2);
    expect(lastTp.pos.z).toBeCloseTo(68, 2);
    expect(lastTp.yaw).toBeCloseTo(0, 4);

    convoy.clear();
  });
});

describe('DesertConvoy — Exfil Pickup, Quist Bed Tracking, Chase & Ending Cruise', () => {
  it('arriveForExfil(true) sweeps into forecourt (z=-206), shows zip-tied Quist, clears boarding hint on [E] -> dr:exfil_boarded', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.dismountAtGate();

    // 7 m from where the middle truck stops: inside the prompt's 8.5 m, outside the 5.6 m at which he boards by himself
    env.player.position.set(DESERT_CONVOY_CONSTANTS.exfilStop - 7, 0, CARGO_PLANE.forecourtExfilPos[2]);

    convoy.arriveForExfil(true);
    expect(convoy.quistCaptured).toBe(true);
    expect(convoy.quistVisible).toBe(true);

    // The trucks back in through the east breach
    const far = convoy.getTruckPosition(new THREE.Vector3());
    expect(far.x).toBeGreaterThan(35);
    env.step(convoy, 3.2);
    expect(convoy.phase).toBe('exfilWaiting');
    expect(convoy.isPlayerBoarded()).toBe(false);
    const parkedPos = convoy.getTruckPosition(new THREE.Vector3());
    expect(Math.abs(parkedPos.z - CARGO_PLANE.forecourtExfilPos[2])).toBeLessThan(2);
    expect(parkedPos.x).toBeCloseTo(DESERT_CONVOY_CONSTANTS.exfilStop, 0);
    // Nose to the road out: it leaves the way it is pointing.
    expect(Math.sin(convoy.getTruckYaw())).toBeLessThan(-0.8);
    expect(env.promptsShown.some(p => p.text.toUpperCase().includes('BOARD EXFIL TRUCK'))).toBe(true);

    // Press [E] (`interact`) to board
    const clearedHintsBefore = env.hintCleared;
    env.pressedActions.add('interact');
    env.step(convoy, 1 / 60);

    expect(convoy.isPlayerBoarded()).toBe(true);
    expect(env.signals).toContain('dr:exfil_boarded');
    expect(env.promptCleared).toBeGreaterThanOrEqual(1);
    expect(env.hintCleared).toBeGreaterThan(clearedHintsBefore);
    expect(env.seat).not.toBeNull();
    expect(env.holstered).toBe(true);

    convoy.clear();
  });

  it('arriveForExfil(false) hides Quist mesh and takes a player standing there aboard once they have stopped', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.dismountAtGate();

    env.player.position.set(
      CARGO_PLANE.forecourtExfilPos[0] + 3.0,
      0,
      CARGO_PLANE.forecourtExfilPos[2],
    );

    convoy.arriveForExfil(false);
    expect(convoy.quistCaptured).toBe(false);
    expect(convoy.quistVisible).toBe(false);

    // He sees them come in and stop before he is on the gun.
    env.step(convoy, 2.8);
    expect(convoy.phase).toBe('exfilWaiting');
    expect(convoy.isPlayerBoarded()).toBe(false);
    env.step(convoy, 1);

    expect(convoy.isPlayerBoarded()).toBe(true);
    expect(env.signals).toContain('dr:exfil_boarded');

    convoy.clear();
  });

  it('setQuistCaptured toggles visibility and getQuistBedPosition transforms local bed coordinates across positions & yaws', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    expect(convoy.quistVisible).toBe(false);

    convoy.setQuistCaptured(true);
    expect(convoy.quistCaptured).toBe(true);
    expect(convoy.quistVisible).toBe(true);

    // Northbound (yaw = 0): world = truckPos + (lx, ly, lz)
    const pt = convoy.trucks.find(t => t.role === 'player')!;
    pt.position.set(10, 0, 140);
    pt.root.position.set(10, 0, 140);
    pt.yaw = 0;

    const [lx, ly, lz] = DESERT_CONVOY_CONSTANTS.quistBedLocal;
    const northPos = convoy.getQuistBedPosition(new THREE.Vector3());
    expect(northPos.x).toBeCloseTo(10 + lx, 3);
    expect(northPos.y).toBeCloseTo(ly, 3);
    expect(northPos.z).toBeCloseTo(140 + lz, 3);

    // Southbound (yaw = Math.PI): world = truckPos + (-lx, ly, -lz)
    pt.position.set(-4, 0, 155);
    pt.root.position.set(-4, 0, 155);
    pt.yaw = Math.PI;
    const southPos = convoy.getQuistBedPosition(new THREE.Vector3());
    expect(southPos.x).toBeCloseTo(-4 - lx, 3);
    expect(southPos.y).toBeCloseTo(ly, 3);
    expect(southPos.z).toBeCloseTo(155 - lz, 3);

    convoy.setQuistCaptured(false);
    expect(convoy.quistCaptured).toBe(false);
    expect(convoy.quistVisible).toBe(false);

    convoy.clear();
  });

  it('chase: bypass, Warren, gate, a loop of the dunes and under the arch; raiders in range behind all the way; it ends and stops', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.arriveForExfil(true);
    env.step(convoy, 3);
    env.player.position.set(DESERT_CONVOY_CONSTANTS.exfilStop, 0, CARGO_PLANE.forecourtExfilPos[2]);
    env.step(convoy, 1);
    convoy.startExfilChase(true);
    expect(convoy.phase).toBe('exfilChase');
    expect(convoy.quistVisible).toBe(true);

    const at = new THREE.Vector3();
    let maxX = -Infinity, empty = 0, longest = 0, outOfTown = 0, visited = 0;
    const gate = convoy.wayOut.gate;
    for (let t = 0; t < 120 && !env.signals.includes('dr:exfil_clear'); t += 0.1) {
      env.step(convoy, 0.1);
      convoy.getTruckPosition(at);
      maxX = Math.max(maxX, at.x);
      const chasing = convoy.bandits.filter(b => b.position.distanceTo(at) < 60).length + (convoy.hauler.fighting ? 1 : 0);
      empty = chasing > 0 ? 0 : empty + 0.1;
      longest = Math.max(longest, empty);
      // Somebody who never fires back must not be spared: the raiders are behind the truck, not ahead of it, once they have caught up.
      if (convoy.along < gate && convoy.along > 60) for (const b of convoy.bandits) if (b.plan === 'station' && b.age > 6) {
        visited++;
        expect(b.position.distanceTo(at)).toBeLessThan(45);
        expect(Math.abs(b.lat)).toBeLessThan(chaseRoom(b.position.x, b.position.z) + 1);
      }
      if (at.z > 100) outOfTown += 0.1;
      convoy.patchHull(500);
    }
    expect(maxX).toBeGreaterThan(49);
    expect(visited).toBeGreaterThan(50);
    expect(longest).toBeLessThan(3);
    // A minute of the dunes, then the arch, and it is over.
    expect(outOfTown).toBeGreaterThan(40);
    expect(env.signals).toContain('dr:hauler_out');
    expect(env.signals).toContain('dr:hauler_needle');
    expect(env.signals).toContain('dr:hauler_dead');
    expect(env.signals.filter(s => s === 'dr:exfil_clear')).toHaveLength(1);

    env.step(convoy, 20);
    const speed = convoy.getTruckPosition(new THREE.Vector3());
    env.step(convoy, 1);
    expect(convoy.getTruckPosition(at).distanceTo(speed)).toBeLessThan(0.5);
    convoy.clear();
  });

  it('a death once the rig is out starts again at the gate, on the gun, with a whole truck and a new rig', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startExfilChase(false);
    for (let i = 0; i < 400 && !env.signals.includes('dr:hauler_out'); i++) {
      env.step(convoy, 0.1);
      convoy.patchHull(500);
    }
    env.step(convoy, 4);
    expect(convoy.hauler.fighting).toBe(true);
    convoy.damageConvoyHull(9999, new THREE.Vector3(), 'brine_hauler_ram');
    expect(env.player.alive).toBe(false);

    // The game clears everything for the checkpoint.
    convoy.clear();
    expect(convoy.hauler.state).toBe('away');
    expect(convoy.resumesAtGate).toBe(true);
    env.signals.length = 0;
    convoy.arriveForExfil(false);
    expect(env.signals).toContain('dr:exfil_boarded');
    convoy.startExfilChase(false);
    expect(convoy.hull).toBe(convoy.maxHull);
    expect(convoy.getTruckPosition(new THREE.Vector3()).z).toBeGreaterThan(45);
    env.step(convoy, 4);
    expect(convoy.hauler.fighting).toBe(true);
    expect(convoy.hauler.frame).toBeGreaterThan(14_000);

    // A new run starts from nothing.
    convoy.reset();
    expect(convoy.resumesAtGate).toBe(false);
  });

  it('the ending: stops on the crest without touching the camera or the player, stands, then rolls for home and stops', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.spawnBanditWave('approach', 2);
    convoy.fireSingleShot();
    const setSeatCountBefore = env.setSeatCalls.length;
    const unparkBefore = env.unparkCalls;
    const teleportsBefore = env.teleportCalls.length;

    convoy.enterEndingCruise();

    expect(convoy.phase).toBe('endingCruise');
    expect(convoy.isPlayerBoarded()).toBe(false);
    expect(env.player.interceptor).toBeNull();
    expect(convoy.bandits).toHaveLength(0);
    expect(convoy.projectiles).toHaveLength(0);
    // The film owns the camera: no setSeat(null), unpark or teleport.
    expect(env.setSeatCalls.length).toBe(setSeatCountBefore);
    expect(env.unparkCalls).toBe(unparkBefore);
    expect(env.teleportCalls.length).toBe(teleportsBefore);

    const [x, , z] = DESERT_CONVOY_CONSTANTS.endingCrest;
    env.step(convoy, 5);
    const stood = convoy.getTruckPosition(new THREE.Vector3());
    expect(Math.hypot(stood.x - x, stood.z - z)).toBeLessThan(0.5);
    // On the top of a dune, tailgate to the town, with nothing but air between it and the wall.
    expect(stood.y).toBeGreaterThan(1.6);
    expect(Math.cos(convoy.getTruckYaw())).toBeCloseTo(-1, 2);
    for (let t = 0.05; t < 1; t += 0.05) expect(groundY(x * (1 - t), z + (62 - z) * t)).toBeLessThan(stood.y + 1.2);

    env.step(convoy, DESERT_CONVOY_CONSTANTS.endingHalt + 40);
    const end = convoy.getTruckPosition(new THREE.Vector3());
    expect(end.z).toBeGreaterThan(DESERT_CONVOY_CONSTANTS.endingCruiseMaxZ - 2);
    expect(end.z).toBeLessThanOrEqual(DESERT_CONVOY_CONSTANTS.endingCruiseMaxZ + 0.05);
    convoy.clear();
  });
});

describe('DesertConvoy — on the sand', () => {
  /** How far the bottom of each wheel is over the ground under it. */
  const wheelGaps = (wheels: readonly THREE.Object3D[], radius: number): number[] => {
    const p = new THREE.Vector3();
    return wheels.map(w => {
      w.getWorldPosition(p);
      return p.y - radius - groundY(p.x, p.z);
    });
  };

  it('keeps every truck on the ground over the whole approach: wheels on the sand, noses up the crests, over the open road and under the arch', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startApproach();
    let high = 0, steep = 0, worst = 0, n = 0;
    const hub = convoy.trucks[1]!.wheels[0]!.getWorldPosition(new THREE.Vector3()).y - convoy.trucks[1]!.position.y;
    for (let t = 0; t < 27; t += 0.05) {
      env.step(convoy, 0.05, 1 / 60);
      for (const truck of convoy.trucks) {
        truck.root.updateMatrixWorld(true);
        high = Math.max(high, truck.position.y);
        steep = Math.max(steep, Math.abs(truck.root.rotation.x));
        for (const g of wheelGaps(truck.wheels, hub)) {
          worst = Math.max(worst, Math.abs(g));
          n++;
        }
        // The arch's feet are 11 m from the middle of the lane.
        if (Math.abs(truck.position.z - DESERT_Z.needle) < 5) expect(Math.abs(truck.position.x - 6)).toBeLessThan(7.5);
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(high).toBeGreaterThan(1.8);
    expect(steep).toBeGreaterThan(0.08);
    // A truck is stiffer than a dune: the odd wheel is a hand's breadth off or in, never more.
    expect(worst).toBeLessThan(0.24);
    // The camera is on the truck and rides with it.
    expect(env.seat!.position.y).toBeGreaterThan(convoy.trucks[1]!.position.y + 2);
    convoy.clear();
  });

  it('keeps raiders on the ground too, except the ones that jump', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startApproach();
    let leapt = 0, across = 0;
    for (let t = 0; t < 26; t += 0.05) {
      env.step(convoy, 0.05, 1 / 60);
      convoy.patchHull(500);
      for (const b of convoy.bandits) {
        const over = b.position.y - groundY(b.position.x, b.position.z);
        expect(over).toBeGreaterThan(-0.35);
        if (b.plan === 'leap') {
          leapt = Math.max(leapt, over);
          if (over > 1 && Math.abs(b.lat) < 4) across++;
        }
      }
    }
    // Well clear of the sand in the middle of the road, in front of the trucks.
    expect(leapt).toBeGreaterThan(2);
    expect(across).toBeGreaterThan(0);
    convoy.clear();
  });

  it('a wreck comes to rest on the dune it lands on, and a grenade goes off on the sand and not under it', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startApproach();
    env.step(convoy, 8);
    const bv = convoy.spawnBanditVehicle('truck', new THREE.Vector3(12, 0, 228), 0, 'approach');
    expect(bv.position.y).toBeCloseTo(groundY(12, 228), 0);
    convoy.damageBandit(bv, 999);
    env.step(convoy, 6);
    const w = convoy.wrecks.find(o => o.id === bv.id)!;
    const up = w.position.y - groundY(w.position.x, w.position.z);
    expect(up).toBeGreaterThan(0.4);
    expect(up).toBeLessThan(1.9);

    // Straight down over a crest 2 m high.
    env.explodeCalls.length = 0;
    convoy.fireSingleShot(new THREE.Vector3(12, 14, 228), new THREE.Vector3(0, -1, 0));
    env.step(convoy, 0.5);
    expect(env.explodeCalls[0]!.pos.y).toBeCloseTo(groundY(12, 228), 1);
    convoy.clear();
  });

  it('the road the chase uses is clear of everything known to stand out there, and never leaves the open ground', () => {
    const path = new SplinePath(CHASE_ROUTE, false);
    const p = new THREE.Vector3(), t = new THREE.Vector3(), out = { x: 0, z: 0 };
    for (let s = 0; s < path.length; s += 1) {
      path.sample(s, p, t);
      if (p.z < 96) continue;
      steerClear(p.x, p.z, out, 1);
      expect(Math.hypot(out.x - p.x, out.z - p.z), `road at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeLessThan(0.01);
    }
  });
});

describe('DesertConvoy — who comes, and when', () => {
  it('never leaves the approach empty for 3 s, brings something at every lookout post, and shows the town before the wall', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startApproach();
    const mid = new THREE.Vector3();
    let empty = 0, longest = 0;
    for (let t = 0; t < 40 && !env.signals.includes('dr:approach_done'); t += 0.1) {
      env.step(convoy, 0.1);
      convoy.getTruckPosition(mid);
      const near = convoy.bandits.filter(b => b.position.distanceTo(mid) < 100);
      empty = near.length > 0 ? 0 : empty + 0.1;
      longest = Math.max(longest, empty);
      // A gunner who drops each of them two seconds after he sees it.
      for (const b of near) if (b.age > 2) convoy.damageBandit(b, 999);
      expect(convoy.bandits.length).toBeLessThanOrEqual(DESERT_CONVOY_CONSTANTS.maxBandits);
    }
    expect(longest).toBeLessThan(3);
    expect(convoy.banditVehiclesDestroyed).toBeGreaterThan(18);
    expect(APPROACH_EVENTS.map(e => e.post).filter(p => p !== undefined)).toEqual([0, 1, 2, 3]);
    expect(APPROACH_EVENTS.some(e => e.raiders.some(r => r[1] === 'leap'))).toBe(true);
    expect(APPROACH_EVENTS.some(e => e.raiders.some(r => r[2] < 0))).toBe(true);
    for (let i = 1; i < APPROACH_EVENTS.length; i++) expect(APPROACH_EVENTS[i]!.z).toBeLessThan(APPROACH_EVENTS[i - 1]!.z);
    for (let i = 1; i < CHASE_EVENTS.length; i++) expect(CHASE_EVENTS[i]!.z).toBeGreaterThan(CHASE_EVENTS[i - 1]!.z);
    expect(env.signals).toContain('dr:town_sighted');
    convoy.clear();
  });

  it('a boarder pulls alongside, lights a satchel, and throws it; shot with it lit, he keeps it', () => {
    for (const shoot of [false, true]) {
      const env = createMockEnv();
      const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
      convoy.startExfilChase(false);
      for (const b of [...convoy.bandits]) convoy.damageBandit(b, 999);
      env.step(convoy, 9);
      let seen = false;
      for (let t = 0; t < 14; t += 1 / 60) {
        const beeps = env.playedSounds.filter(id => id === 'bomber_beep').length;
        env.step(convoy, 1 / 60);
        const b = convoy.bandits.find(o => o.plan === 'board');
        if (!b || env.playedSounds.filter(id => id === 'bomber_beep').length === beeps) continue;
        seen = true;
        expect(b.position.distanceTo(convoy.getTruckPosition(new THREE.Vector3()))).toBeLessThan(8);
        if (shoot) {
          convoy.damageBandit(b, 999);
          break;
        }
        if (env.feeds.length > 200) break;
      }
      expect(seen).toBe(true);
      expect(env.feeds.includes('HIS OWN SATCHEL!')).toBe(shoot);
      if (!shoot) expect(env.playedSounds).toContain('grenade_explode');
      convoy.clear();
    }
  });
});

describe('DesertConvoy — Jackal Combination .50-Cal HMG + 40mm Smart-AGL (RMB Zoom, Hold R Switch)', () => {
  it('supports 360° yaw rotation, clamps pitch to [-25°, +45°], zooms on RMB, and fires 40mm AGL on LMB after Hold R', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();

    const fullTurnMouseDx = (Math.PI * 2.2) / env.player.sensitivity;
    env.ctx.input.simulateLook(fullTurnMouseDx, 0);
    env.step(convoy, 1 / 60);
    expect(Number.isFinite(convoy.yaw)).toBe(true);
    expect(Math.abs(convoy.yaw)).toBeLessThanOrEqual(Math.PI + 1e-4);

    env.ctx.input.simulateLook(0, 10000);
    env.step(convoy, 1 / 60);
    expect(convoy.pitch).toBeCloseTo(DESERT_CONVOY_CONSTANTS.pitchMin, 4);

    env.ctx.input.simulateLook(0, -10000);
    env.step(convoy, 1 / 60);
    expect(convoy.pitch).toBeCloseTo(DESERT_CONVOY_CONSTANTS.pitchMax, 4);

    // RMB (`aim`) zooms optic without firing grenades
    env.downActions.add('aim');
    env.step(convoy, 0.5);
    expect(convoy.zoomed).toBe(true);
    expect(env.zoomFov).toBeLessThan(DESERT_CONVOY_CONSTANTS.turretFov - 15);
    expect(env.playedSounds.filter(s => s === 'mgl_shot')).toHaveLength(0);
    env.downActions.delete('aim');
    env.step(convoy, 0.5);
    expect(convoy.zoomed).toBe(false);

    // Hold R (>= 0.35s) switches from .50 HMG to 40mm Smart-AGL, then LMB fires at ~2.8 rps
    expect(convoy.weaponMode).toBe('hmg');
    env.downActions.add('reload');
    env.step(convoy, DESERT_CONVOY_CONSTANTS.holdRSeconds + 0.05);
    env.downActions.delete('reload');
    expect(convoy.weaponMode).toBe('agl');

    env.downActions.add('fire');
    env.step(convoy, 1.0);
    env.downActions.delete('fire');
    const mglCount1s = env.playedSounds.filter(s => s === 'mgl_shot').length;
    expect(mglCount1s).toBeGreaterThanOrEqual(2);
    expect(mglCount1s).toBeLessThanOrEqual(4);
    expect(env.playedSounds).toContain('autocannon_fire');

    convoy.clear();
  });

  it('fires rapid .50-cal HMG on LMB (~10.5 rps, ~52 rounds to overheat), vents steam, locks out HMG while Hold-R AGL stays ready, then resumes', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    // Past the last of the raiders, where the flank trucks have nobody to shoot at: only his own gun is heard.
    convoy.startWallLoop();
    env.downActions.add('fire');

    // Fire 1.0s at 10.5 rps -> ~10-11 rounds
    env.step(convoy, 1.0);
    const hmgCount1s = env.playedSounds.filter(s => s === 'hmg_shot').length;
    expect(hmgCount1s).toBeGreaterThanOrEqual(9);
    expect(hmgCount1s).toBeLessThanOrEqual(12);
    expect(env.playedSounds).toContain('hmg_shot');

    // Keep firing until ~52-round heat triggers overheat (~4.5s more)
    env.step(convoy, 5.0);
    expect(convoy.heat.overheated).toBe(true);
    expect(env.playedSounds).toContain('steam_burst');

    // Clicking fire while overheated should NOT fire HMG and plays weapon_dry
    const shotsBeforeLockout = env.playedSounds.filter(s => s === 'hmg_shot').length;
    env.pressedActions.add('fire');
    env.step(convoy, 0.25);
    expect(env.playedSounds.filter(s => s === 'hmg_shot').length).toBe(shotsBeforeLockout);
    expect(env.playedSounds).toContain('weapon_dry');

    // Holding R switches to 40mm AGL which can still fire independently while HMG vents!
    env.downActions.delete('fire');
    env.downActions.add('reload');
    env.step(convoy, DESERT_CONVOY_CONSTANTS.holdRSeconds + 0.05);
    env.downActions.delete('reload');
    expect(convoy.weaponMode).toBe('agl');
    env.downActions.add('fire');
    env.step(convoy, 0.1);
    env.downActions.delete('fire');
    expect(env.playedSounds).toContain('mgl_shot');

    // Switch back to HMG with Hold R and vent back down to cool
    env.downActions.add('reload');
    env.step(convoy, DESERT_CONVOY_CONSTANTS.holdRSeconds + 0.05);
    env.downActions.delete('reload');
    expect(convoy.weaponMode).toBe('hmg');
    env.step(convoy, 3.0);
    expect(convoy.heat.overheated).toBe(false);
    expect(convoy.heat.value).toBeLessThan(0.15);

    // Firing resumes cleanly after vent
    env.downActions.add('fire');
    env.step(convoy, 0.25);
    expect(env.playedSounds.filter(s => s === 'hmg_shot').length).toBeGreaterThan(shotsBeforeLockout);

    convoy.clear();
  });

  it('simulates ballistic gravity drop on 40mm projectiles and detonates with 210 explosive damage (4.8m) + 95 structural damage (3.4m)', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    // Place a human Saltblood enemy 28m straight ahead of the launcher muzzle
    const muzzle = new THREE.Vector3(0, 2.5, 180);
    const enemy: MockEnemy = {
      id: 'saltblood_raider',
      alive: true,
      hp: 100,
      position: new THREE.Vector3(0, 0, 152),
      center: new THREE.Vector3(0, 1.8, 152),
    };
    env.mockEnemies.push(enemy);

    convoy.fireSingleShot(muzzle, new THREE.Vector3(0, 0, -1));
    expect(convoy.projectiles).toHaveLength(1);
    const p = convoy.projectiles[0]!;
    const startY = p.position.y;

    // Step 0.1s (~11m flown): projectile must have arced downward under gravity (-14 m/s²)
    env.step(convoy, 0.1);
    expect(convoy.projectiles).toHaveLength(1);
    expect(p.position.z).toBeLessThan(172);
    expect(p.position.y).toBeLessThan(startY - 0.05);
    expect(p.velocity.y).toBeLessThan(-1.0);

    // Step another 0.35s so it reaches and detonates on/near the enemy at z = 152
    env.step(convoy, 0.35);
    expect(convoy.projectiles).toHaveLength(0);
    expect(env.explodeCalls.length).toBeGreaterThanOrEqual(1);
    const blast = env.explodeCalls[0]!;
    expect(blast.spec.source).toBe('mgl');
    expect(blast.spec.kind).toBe('grenade');
    expect(blast.spec.damage).toBe(210);
    expect(blast.spec.radius).toBe(4.8);
    expect(blast.spec.worldObject).toBe(true);

    // Human enemy blasted & killed with gore FX
    expect(enemy.alive).toBe(false);
    expect(env.enemyDamages.length).toBeGreaterThanOrEqual(1);
    expect(env.playedSounds).toContain('grenade_explode');

    // Controlled structural destruction blast applied with source: 'mgl'
    expect(env.blastCalls.length).toBeGreaterThanOrEqual(1);
    expect(env.blastCalls[0]!.source).toBe('mgl');
    expect(env.blastCalls[0]!.radius).toBe(DESERT_CONVOY_CONSTANTS.grenadeStructRadius);
    expect(env.blastCalls[0]!.amount).toBe(DESERT_CONVOY_CONSTANTS.grenadeStructDamage);

    convoy.clear();
  });

  it('smashes weak destructible structures along the path when convoy Jackals are rolling', () => {
    const fakeShackCol: FakeCollider = {
      handle: 888,
      translation: new THREE.Vector3(0, 1, DESERT_Z.approachStart - 2),
      setTranslation() {},
      setRotation() {},
    };
    const env = createMockEnv({
      worldHitPoint: new THREE.Vector3(0, 1.05, DESERT_Z.approachStart - 2),
      worldHitCollider: fakeShackCol,
    });
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    env.step(convoy, 0.15);

    expect(env.ramCalls.length).toBeGreaterThan(0);
    expect(env.ramCalls[0]!.ramClass).toBe('medium');
    expect(env.ramCalls[0]!.speed).toBeGreaterThanOrEqual(12);

    convoy.clear();
  });
});

describe('DesertConvoy — Saltblood 2-Up Motos, 2-Up Quads, Colored Technicals & ExtraTarget Integration', () => {
  it('spawns 2-up motos (75 HP), 2-up quads (115 HP) & colored technicals (240 HP), silences rear pillion gunners when sniped, and blows them up', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.spawnBanditWave('approach', 4);
    expect(convoy.bandits).toHaveLength(4);

    const bikes = convoy.bandits.filter(b => b.kind === 'bike');
    const quads = convoy.bandits.filter(b => b.kind === 'quad');
    const trucks = convoy.bandits.filter(b => b.kind === 'truck');
    expect(bikes.length).toBeGreaterThanOrEqual(2);
    expect(quads.length).toBeGreaterThanOrEqual(1);
    expect(trucks.length).toBeGreaterThanOrEqual(1);
    expect(bikes[0]!.maxHp).toBe(DESERT_CONVOY_CONSTANTS.bikeMaxHp);
    expect(quads[0]!.maxHp).toBe(DESERT_CONVOY_CONSTANTS.quadMaxHp);
    expect(trucks[0]!.maxHp).toBe(DESERT_CONVOY_CONSTANTS.truckMaxHp);

    // 2-up motos and quads have BOTH driverRider and rear pillion gunnerRider visible & armed
    const targetQuad = quads[0]!;
    expect(targetQuad.driverRider).not.toBeNull();
    expect(targetQuad.gunnerRider).not.toBeNull();
    expect(targetQuad.gunnerAlive).toBe(true);
    expect(targetQuad.gunnerRider!.root.visible).toBe(true);

    // Sniping the rear pillion shooter on a quad kills & hides the gunner without destroying the quad yet!
    const quadGunnerZone = targetQuad.zones.find(z => z.kind === 'gunner')!;
    const quadDestroyedByGunnerHit = convoy.damageBanditZone(targetQuad, quadGunnerZone, 60, targetQuad.center, 'jackal_hmg');
    expect(quadDestroyedByGunnerHit).toBe(false);
    expect(targetQuad.alive).toBe(true);
    expect(targetQuad.gunnerAlive).toBe(false);
    expect(targetQuad.gunnerRider!.root.visible).toBe(false);
    expect(env.feeds).toContain('REAR GUNNER DOWN!');

    // Blowing up the quad destroys it cleanly and awards quadScore
    const quadDestroyed = convoy.damageBandit(targetQuad, 200, 'mgl');
    expect(quadDestroyed).toBe(true);
    expect(targetQuad.alive).toBe(false);
    expect(env.feeds).toContain('SALTBLOOD QUAD DESTROYED!');

    // Direct rider kill on a 2-up motorcycle triggers gore burst + bike flip
    const targetBike = bikes[0]!;
    expect(targetBike.driverRider).not.toBeNull();
    expect(targetBike.gunnerRider).not.toBeNull();
    const riderZone = targetBike.zones.find(z => z.kind === 'rider')!;
    const riderKilled = convoy.damageBanditZone(targetBike, riderZone, 125, targetBike.center, 'mgl');
    expect(riderKilled).toBe(true);
    expect(targetBike.alive).toBe(false);
    expect(env.gibBursts.length).toBeGreaterThanOrEqual(1);
    expect(env.bloodMists.length).toBeGreaterThanOrEqual(1);
    expect(env.playedSounds).toContain('gore_splat');

    // Spawn side-gate technicals from west and east gates — verify distinct Saltblood warband liveries!
    convoy.spawnSideGateTruck('west');
    convoy.spawnSideGateTruck('east');
    const westGate = SIDE_GATES.find(g => g.id === 'west')!;
    const eastGate = SIDE_GATES.find(g => g.id === 'east')!;
    const westTruck = convoy.bandits[convoy.bandits.length - 2]!;
    const eastTruck = convoy.bandits[convoy.bandits.length - 1]!;
    expect(westTruck.position.x).toBeCloseTo(westGate.x, 0);
    expect(eastTruck.position.x).toBeCloseTo(eastGate.x, 0);
    expect(westTruck.liveryColor).not.toBe(eastTruck.liveryColor);
    // Out from under the wall, not out of thin air in front of it.
    expect(westTruck.position.z).toBeLessThan(westGate.z);

    // Position a technical directly ahead of the player Jackal turret
    const targetTruck = trucks[0]!;
    const mid = convoy.getTruckPosition(new THREE.Vector3());
    targetTruck.position.set(mid.x, 0, mid.z - 22);
    targetTruck.yaw = 0;
    targetTruck.root.position.copy(targetTruck.position);
    targetTruck.root.rotation.set(0, 0, 0);

    // Damage below 50% HP and verify heavy dark smoke emits
    targetTruck.hp = targetTruck.maxHp * 0.4;
    env.step(convoy, 0.4);
    expect(env.smokeCalls.length).toBeGreaterThan(0);

    // Aim straight north toward truck and shred with LMB .50 HMG + RMB 40mm AGL. The truck is held 20 m dead ahead every
    // frame: left to its own driving it wanders by the random numbers drawn before, and out of the line of fire.
    const curMid = new THREE.Vector3();
    convoy.setAim(0, -0.05);
    env.downActions.add('fire');
    env.downActions.add('aim');
    for (let f = 0; f < 84 && targetTruck.alive; f++) {
      convoy.getTruckPosition(curMid);
      targetTruck.position.set(curMid.x, 0, curMid.z - 20);
      targetTruck.yaw = 0;
      targetTruck.root.position.copy(targetTruck.position);
      env.step(convoy, 1 / 60);
    }
    env.downActions.delete('fire');
    env.downActions.delete('aim');
    env.step(convoy, 0.4);

    expect(targetTruck.alive).toBe(false);
    expect(convoy.banditVehiclesDestroyed).toBeGreaterThanOrEqual(3);
    expect(env.explosions.length).toBeGreaterThanOrEqual(3);
    expect(convoy.wrecks.length).toBeGreaterThanOrEqual(1);
    expect(env.progressionAwards.length).toBeGreaterThanOrEqual(3);
    expect(env.emittedEvents.some(e => e.event === 'vehicle:destroyed')).toBe(true);
    expect(env.feeds.length).toBeGreaterThanOrEqual(3);

    // Step wrecks to verify tumbling physics & eventual expiry cleanup
    const old = convoy.wrecks.map(w => w.id);
    env.step(convoy, 14);
    expect(convoy.wrecks.some(w => old.includes(w.id))).toBe(false);

    convoy.clear();
  });

  it('registers ExtraTarget so on-foot shots & blasts destroy bandits when dismounted', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.dismountAtGate();
    expect(env.registeredExtraTargets.size).toBe(1);
    const extraTarget = [...env.registeredExtraTargets][0]!;

    convoy.spawnSideGateTruck('west');
    const truck = convoy.bandits[0]!;
    expect(truck.collider).not.toBeNull();

    const handled = extraTarget.shot(
      truck.collider!,
      new THREE.Vector3(truck.position.x, 1.5, truck.position.z),
      100,
      'rifle',
    );
    expect(handled).toBe(true);
    expect(truck.hp).toBeLessThan(truck.maxHp);

    extraTarget.blast(truck.position.clone(), {
      radius: 8,
      damage: 220,
      kind: 'grenade',
      source: 'grenade',
      team: 'player',
    });
    expect(truck.alive).toBe(false);
    expect(convoy.banditVehiclesDestroyed).toBe(1);

    convoy.clear();
  });

  it('skips duplicate local progression awards on co-op guests', () => {
    const env = createMockEnv({ guest: true });
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.spawnBanditWave('approach', 1);
    const bandit = convoy.bandits[0]!;
    const extraTarget = [...env.registeredExtraTargets][0]!;

    extraTarget.blast(bandit.position.clone(), {
      radius: 12,
      damage: 500,
      kind: 'rocket',
      source: 'rocket',
      team: 'player',
    });

    expect(bandit.alive).toBe(false);
    expect(convoy.banditVehiclesDestroyed).toBe(1);
    expect(env.progressionAwards).toHaveLength(0);

    convoy.clear();
  });
});

describe('DesertConvoy — Cleanup, Reset & Real Audio Catalog Validation', () => {
  it('clear() and reset() release all overrides, colliders, projectiles, loops, ExtraTargets, and scene roots cleanly', () => {
    const env = createMockEnv();
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    convoy.startApproach();
    convoy.spawnBanditWave('approach', 3);
    convoy.fireSingleShot();
    env.downActions.add('aim');
    env.step(convoy, 0.05);

    expect(env.liveColliders.size).toBe(3);
    expect(env.registeredExtraTargets.size).toBe(1);
    expect(convoy.projectiles.length).toBeGreaterThanOrEqual(1);

    convoy.reset();

    expect(convoy.phase).toBe('idle');
    expect(convoy.isPlayerBoarded()).toBe(false);
    expect(convoy.bandits).toHaveLength(0);
    expect(convoy.wrecks).toHaveLength(0);
    expect(convoy.projectiles).toHaveLength(0);
    expect(convoy.banditVehiclesDestroyed).toBe(0);
    expect(env.liveColliders.size).toBe(0);
    expect(env.registeredExtraTargets.size).toBe(0);
    expect(env.seat).toBeNull();
    expect(env.zoomFov).toBeNull();
    expect(env.holstered).toBe(false);
    expect(env.parked).toBe(false);
    expect(env.player.interceptor).toBeNull();
    expect(env.stoppedLoops).toContain('truck_engine_loop');
  });

  it('only plays sound and loop IDs that exist in the real audio catalog', () => {
    const env = createMockEnv({
      worldHitPoint: new THREE.Vector3(0, 2, DESERT_Z.wallLine),
    });
    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);

    // Exercise every major Mk 19, gore, bandit, exfil & endingCruise code path
    convoy.startApproach();
    convoy.spawnBanditWave('approach', 4);
    env.downActions.add('aim');
    env.downActions.add('fire');
    env.step(convoy, 6.0); // fires .50 HMG while zoomed, overheats
    env.pressedActions.add('fire');
    env.step(convoy, 0.1); // dry click
    env.downActions.delete('fire');
    // Hold R to switch to 40mm AGL and fire grenades
    env.downActions.add('reload');
    env.step(convoy, DESERT_CONVOY_CONSTANTS.holdRSeconds + 0.05);
    env.downActions.delete('reload');
    env.downActions.add('fire');
    env.step(convoy, 1.5); // fires 40mm grenades and detonates on wall/ground
    env.downActions.delete('fire');
    env.downActions.delete('aim');

    // Kill a rider directly to trigger rider gore_splat + gib_rain
    const bike = convoy.bandits.find(b => b.kind === 'bike');
    if (bike) {
      const rider = bike.zones.find(z => z.kind === 'rider')!;
      convoy.damageBanditZone(bike, rider, 200, bike.center, 'mgl');
    }

    // Destroy remaining bandits via blast to trigger explosion & wreck audio
    const extra = [...env.registeredExtraTargets][0]!;
    for (const b of [...convoy.bandits]) {
      extra.blast(b.position.clone(), {
        radius: 12,
        damage: 500,
        kind: 'barrel',
        source: 'mgl',
        team: 'player',
      });
    }
    env.step(convoy, 2.0);

    convoy.startWallLoop();
    convoy.dismountAtGate();
    env.player.position.set(CARGO_PLANE.forecourtExfilPos[0], 0, CARGO_PLANE.forecourtExfilPos[2]);
    convoy.arriveForExfil(true);
    env.step(convoy, 4);
    convoy.startExfilChase(true);
    for (let i = 0; i < 100; i++) {
      env.step(convoy, 1);
      convoy.patchHull(500);
    }
    convoy.enterEndingCruise();
    env.step(convoy, 1.0);
    convoy.clear();

    const allIds = new Set([...env.playedSounds, ...env.startedLoops]);
    expect(allIds.size).toBeGreaterThan(0);
    expect(allIds.has('mgl_shot')).toBe(true);
    expect(allIds.has('grenade_explode')).toBe(true);
    expect(allIds.has('gore_splat')).toBe(true);
    for (const id of allIds) {
      expect(lookup(id), `Audio catalog missing sound ID "${id}"`).toBeDefined();
    }
  });

  it('invokes physics.raycast and world.objects.tryVehicleRam with their receivers bound during moving convoy updates', () => {
    const env = createMockEnv();
    const fakeCollider = { handle: 99999 };
    let rayCalls = 0;
    let ramCalls = 0;
    const physicsObj = {
      ...env.ctx.physics,
      sentinel: 'PHYSICS_OK',
      raycast(this: { sentinel?: string }, origin: THREE.Vector3) {
        if (this?.sentinel !== 'PHYSICS_OK') throw new TypeError('detached physics.raycast');
        rayCalls++;
        return { collider: fakeCollider, point: origin.clone(), normal: new THREE.Vector3(0, 0, 1), distance: 1.5 };
      },
    };
    const objectsObj = {
      ...env.ctx.world.objects,
      sentinel: 'OBJECTS_OK',
      tryVehicleRam(this: { sentinel?: string }) {
        if (this?.sentinel !== 'OBJECTS_OK') throw new TypeError('detached objects.tryVehicleRam');
        ramCalls++;
        return { breached: true };
      },
    };
    (env.ctx as unknown as { physics: unknown }).physics = physicsObj;
    (env.ctx.world as unknown as { objects: unknown }).objects = objectsObj;

    const convoy = new DesertConvoy(env.ctx, env.runner, env.ui);
    convoy.startApproach();
    expect(() => env.step(convoy, 0.4)).not.toThrow();
    expect(rayCalls).toBeGreaterThan(0);
    expect(ramCalls).toBeGreaterThan(0);
    convoy.clear();
  });
});


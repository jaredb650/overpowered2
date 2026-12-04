/**
 * Unit & behavioral tests for the three new player-usable emplacements:
 * Mortar (`mortar`), Twin AA Gun (`aa`), and Belt-Fed Grenade Launcher (`gl`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { ExplosionSpec, VehicleRadarTarget } from '../../core/gameplay';
import type { ExtraTarget } from '../../enemies/vehicles';
import { ModelMaterials } from '../../progression/modelkit';
import { EXPLOSIONS } from '../../weapons/data';
import { Emplacements } from '../emplacement';
import type { SeatRig } from '../seat';
import {
  AA_MAX_RANGE,
  AA_PROX_RADIUS,
  AA_RPS,
  AA_SHELL_SPEED,
  GL_BELT_SIZE,
  GL_BLAST_RADIUS,
  GL_RELOAD_SECONDS,
  GL_RPS,
  GL_SPEED,
  MORTAR_BLAST_RADIUS,
  MORTAR_CYCLE_SECONDS,
  MORTAR_DROP_DELAY,
  MortarLandingRing,
  mortarFlightTime,
  sampleParabola,
  solveLeadPoint,
  solveMortarLaunch,
} from './ballistics';
import { buildAaModel } from './aaModel';
import { buildGlModel, GL_PIVOT_Y } from './glModel';
import { getEmplacementKit } from './kit';
import { buildMortarModel, MORTAR_BASEPLATE_DIAM, MORTAR_TUBE_LEN } from './mortarModel';

interface ExplodeEvent {
  at: THREE.Vector3;
  spec: ExplosionSpec;
}

function makeTestEnv(opts?: {
  terrainY?: (x: number, z: number) => number;
  aircraft?: VehicleRadarTarget[];
  drones?: { alive: boolean; id: string; center: THREE.Vector3; velocity: THREE.Vector3 }[];
}) {
  let nextHandle = 1;
  const colliders = new Map<number, { handle: number; pos: THREE.Vector3; rot: THREE.Quaternion; half: THREE.Vector3 }>();
  const scene = new THREE.Scene();
  const explosions: ExplodeEvent[] = [];
  const fxExplosions: THREE.Vector3[] = [];
  const sounds: string[] = [];
  const feeds: string[] = [];
  const liquidated: string[] = [];
  const addedExtras: ExtraTarget[] = [];

  let fireDown = false;
  let firePressed = false;
  let reloadPressed = false;
  let interactPressed = false;
  const terrainY = opts?.terrainY ?? (() => 0);

  const ctx = {
    time: { elapsed: 0, dt: 0.016, paused: false },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 1000),
      materials: { patch: <T>(m: T) => m },
      lights: { flash: vi.fn() },
    },
    physics: {
      addStaticBox: (pos: THREE.Vector3, half: THREE.Vector3) => {
        const handle = nextHandle++;
        const rec = { handle, pos: pos.clone(), rot: new THREE.Quaternion(), half: half.clone() };
        colliders.set(handle, rec);
        return {
          handle,
          setTranslation: (v: THREE.Vector3) => rec.pos.copy(v),
          setRotation: (q: THREE.Quaternion) => rec.rot.copy(q),
          setHalfExtents: (h: THREE.Vector3) => rec.half.copy(h),
        };
      },
      raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        if (dir.y < -0.5) {
          const gy = terrainY(origin.x, origin.z);
          const dist = (origin.y - gy) / -dir.y;
          if (dist >= 0 && dist <= maxDist) {
            return { distance: dist, point: new THREE.Vector3(origin.x, gy, origin.z), normal: new THREE.Vector3(0, 1, 0) };
          }
        }
        return null;
      },
      raycastInto: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, _mask: number, out: { distance: number; point: THREE.Vector3; normal: THREE.Vector3 }) => {
        if (dir.y < -1e-4) {
          // Intersect against ground height at segment midpoint.
          const midX = origin.x + dir.x * maxDist * 0.5;
          const midZ = origin.z + dir.z * maxDist * 0.5;
          const gy = terrainY(midX, midZ);
          const t = (gy - origin.y) / dir.y;
          if (t >= 0 && t <= maxDist) {
            out.distance = t;
            out.point.set(origin.x + dir.x * t, gy, origin.z + dir.z * t);
            out.normal.set(0, 1, 0);
            return true;
          }
        }
        return false;
      },
      world: {},
    },
    world: {
      nav: {
        groundHeight: (x: number, _y: number, z: number) => terrainY(x, z),
        nearest: () => false,
      },
    },
    player: {
      position: new THREE.Vector3(0, 0, 1),
      eye: new THREE.Vector3(0, 1.6, 1),
      velocity: new THREE.Vector3(),
      sensitivity: 0.002,
      lookScale: 1,
      invertY: false,
      alive: true,
      parked: false,
      park: vi.fn(),
      unpark: vi.fn(),
      teleport: vi.fn(),
    },
    input: {
      frameLook: { x: 0, y: 0 },
      pressed: (k: string) =>
        (k === 'interact' && interactPressed)
        || (k === 'fire' && firePressed)
        || (k === 'reload' && reloadPressed),
      isDown: (k: string) => k === 'fire' && fireDown,
      labelFor: () => 'E',
    },
    audio: {
      play: (id: string) => sounds.push(id),
      startLoop: vi.fn(() => ({ alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
    },
    fx: {
      explosion: (p: THREE.Vector3) => fxExplosions.push(p.clone()),
      chips: vi.fn(),
      embers: vi.fn(),
      sparks: vi.fn(),
      smoke: vi.fn(),
      muzzleFlash: vi.fn(),
      tracer: vi.fn(),
      shellCasing: vi.fn(),
    },
    hud: {
      hitMarker: vi.fn(),
      feed: (t: string) => feeds.push(t),
      follow: () => () => {},
      seat: vi.fn(),
    },
    camera: {
      addTrauma: vi.fn(),
      kick: vi.fn(),
      setSeat: vi.fn(),
      clearSeat: vi.fn(),
      syncSeat: vi.fn(),
      setZoom: vi.fn(),
    },
    events: {
      on: () => () => {},
      emit: (type: string, payload: { label?: string }) => {
        if (type === 'world:liquidated' && payload.label) liquidated.push(payload.label);
      },
    },
    enemies: {
      alive: opts?.drones ?? [],
      vehicles: {
        addExtra: (extra: ExtraTarget) => addedExtras.push(extra),
        removeExtra: vi.fn(),
        listTargets: (out: VehicleRadarTarget[]) => {
          out.length = 0;
          if (opts?.aircraft) out.push(...opts.aircraft);
          return out;
        },
      },
      applyDamage: vi.fn(),
    },
    combat: {
      fireRay: vi.fn(),
      explode: (at: THREE.Vector3, spec: ExplosionSpec) => {
        explosions.push({ at: at.clone(), spec: { ...spec } });
      },
    },
  } as unknown as Ctx;

  let currentSeat: unknown = null;
  const rig = {
    get occupied() {
      return currentSeat !== null;
    },
    get seat() {
      return currentSeat;
    },
    set seat(s: unknown) {
      currentSeat = s;
    },
    hud: { open: vi.fn() },
    shell: { show: vi.fn(), hide: vi.fn(), update: vi.fn() },
    holdGrade: vi.fn(),
    releaseGrade: vi.fn(),
  } as unknown as SeatRig;

  const materials = new ModelMaterials(ctx);
  const emplacements = new Emplacements(ctx, materials, rig, vi.fn());

  return {
    ctx,
    rig,
    scene,
    emplacements,
    explosions,
    fxExplosions,
    sounds,
    feeds,
    liquidated,
    setFire: (down: boolean, pressed = false) => {
      fireDown = down;
      firePressed = pressed;
    },
    setReload: (pressed: boolean) => {
      reloadPressed = pressed;
    },
    setInteract: (pressed: boolean) => {
      interactPressed = pressed;
    },
  };
}

describe('Extended Player-Usable Emplacements (Mortar, AA Gun, GL Mount)', () => {
  it('mortar ballistics land within 3 m of the preview ring at 50, 150, and 300 m with 4–9 s flight times', () => {
    const env = makeTestEnv({
      // Gentle rolling slope to verify terrain-following accuracy too.
      terrainY: (x, z) => Math.sin(z * 0.02) * 3.5 + Math.cos(x * 0.03) * 1.2,
    });
    const mortar = env.emplacements.place({ kind: 'mortar', pos: new THREE.Vector3(0, 0, 0), yaw: 0 });
    const ctrl = mortar.controller!;
    expect(mortar.kind).toBe('mortar');

    for (const testRange of [50, 150, 300]) {
      env.explosions.length = 0;
      ctrl.setMortarRange(testRange, 0);
      const expectedTarget = ctrl.mortarTarget.clone();
      const tof = mortarFlightTime(testRange);
      expect(tof).toBeGreaterThanOrEqual(4.0);
      expect(tof).toBeLessThanOrEqual(9.0);

      // Fire one mortar shell via controller update (simulated drop + flight).
      const prevExplosions = env.explosions.length;
      ctrl.update(0.02, 0, ctrl.mortarPitchForRange(), true, null, null, mortar.heat);
      // Advance through drop delay (0.34 s) and full flight arc (tof + 0.5 s margin).
      const steps = Math.ceil((MORTAR_DROP_DELAY + tof + 0.6) / 0.02);
      for (let i = 0; i < steps; i++) {
        env.emplacements.update(0.02, true);
      }

      expect(env.explosions.length).toBeGreaterThan(prevExplosions);
      const impact = env.explosions[env.explosions.length - 1]!;
      const horizErr = Math.hypot(impact.at.x - expectedTarget.x, impact.at.z - expectedTarget.z);
      expect(horizErr).toBeLessThan(3.0);
      expect(impact.spec.radius).toBe(MORTAR_BLAST_RADIUS);
      // Measured flight from launch to impact matches the predicted time and stays inside 4-9 s.
      const flown = env.emplacements.ordnance!.lastMortarImpactTof;
      expect(flown).toBeGreaterThanOrEqual(4.0);
      expect(flown).toBeLessThanOrEqual(9.0);
      expect(Math.abs(flown - tof)).toBeLessThan(0.05);
      // Verify lethal damage to standard soldiers (70–90 HP) inside 5 m radius.
      const falloffAt5m = 1 - (5 / impact.spec.radius) * (1 - EXPLOSIONS[impact.spec.kind].edgeDamage);
      expect(impact.spec.damage * falloffAt5m).toBeGreaterThanOrEqual(90);

      // Advance past cycle cooldown so the next range test can fire cleanly.
      for (let i = 0; i < Math.ceil(MORTAR_CYCLE_SECONDS / 0.05); i++) {
        env.emplacements.update(0.05, true);
      }
    }
  });

  it('mortar enforces 1 shot per 2.5 s cadence and pure parabola lands exact', () => {
    const origin = new THREE.Vector3(0, 1.15, 0);
    const target = new THREE.Vector3(0, 4.0, -200);
    const vel = new THREE.Vector3();
    const sol = solveMortarLaunch(origin, target, 200, vel);
    expect(sol.tof).toBeGreaterThanOrEqual(4);
    expect(sol.tof).toBeLessThanOrEqual(9);
    const end = sampleParabola(origin, vel, 15.0, sol.tof, new THREE.Vector3());
    expect(end.distanceTo(target)).toBeLessThan(0.05);

    const env = makeTestEnv();
    const mortar = env.emplacements.place({ kind: 'mortar', pos: new THREE.Vector3(), yaw: 0 });
    mortar.man(env.rig);
    env.setFire(true, true);

    // Hold trigger for 5.6 seconds: should drop/launch 2 shells (at t~0.34 s and t~2.84 s), not 3 (3rd starts at 5.0s -> launches at 5.34s, so test 4.6 s = 2 shells).
    let spawns = 0;
    const origSpawn = env.emplacements.ordnance!.spawnMortar.bind(env.emplacements.ordnance!);
    vi.spyOn(env.emplacements.ordnance!, 'spawnMortar').mockImplementation((...args) => {
      spawns++;
      return origSpawn(...args);
    });
    for (let i = 0; i < 230; i++) {
      env.emplacements.update(0.02, false); // 4.6 s
    }
    expect(spawns).toBe(2);
  });

  it('AA gun fires alternating barrels at 6 rps, bursts on proximity <= 6 m of aircraft, computes lead, and overheats at ~6 s with ~3 s cooldown', () => {
    // 1. Lead math check on moving aircraft.
    const shooter = new THREE.Vector3(0, 1.25, 0);
    const planePos = new THREE.Vector3(0, 40, -160);
    const planeVel = new THREE.Vector3(24, 0, 0);
    const lead = new THREE.Vector3();
    const tFlight = solveLeadPoint(shooter, planePos, planeVel, AA_SHELL_SPEED, lead);
    expect(tFlight).toBeGreaterThan(0);
    const planeAtImpact = planePos.clone().addScaledVector(planeVel, tFlight);
    expect(lead.distanceTo(planeAtImpact)).toBeLessThan(0.5);

    // 2. Live AA gun firing rate, overheat (~6 s) and cooldown (~3 s).
    const chopper: VehicleRadarTarget = {
      id: 1,
      kind: 'chopper',
      label: 'CHOPPER',
      position: new THREE.Vector3(0, 22, -75),
      velocity: new THREE.Vector3(8, 0, 0),
      airborne: true,
    };
    const env = makeTestEnv({ aircraft: [chopper] });
    const aa = env.emplacements.place({ kind: 'aa', pos: new THREE.Vector3(), yaw: 0 });
    aa.man(env.rig);

    let aaShots = 0;
    const origSpawn = env.emplacements.ordnance!.spawnAa.bind(env.emplacements.ordnance!);
    vi.spyOn(env.emplacements.ordnance!, 'spawnAa').mockImplementation((...args) => {
      aaShots++;
      return origSpawn(...args);
    });

    env.setFire(true, true);
    let overheatTime = -1;
    const dt = 0.02;
    for (let i = 0; i < 400; i++) {
      env.emplacements.update(dt, false);
      if (aa.heat.overheated && overheatTime < 0) {
        overheatTime = (i + 1) * dt;
        break;
      }
    }
    expect(overheatTime).toBeGreaterThanOrEqual(5.3);
    expect(overheatTime).toBeLessThanOrEqual(6.7);
    const measuredRps = aaShots / overheatTime;
    expect(measuredRps).toBeGreaterThanOrEqual(AA_RPS - 0.5);
    expect(measuredRps).toBeLessThanOrEqual(AA_RPS + 0.5);
    // Lead pip was populated for the airborne chopper.
    expect(aa.controller!.hudState.leadPips.length).toBe(1);

    // Release trigger and time cool-down back to ready (~3 s).
    env.setFire(false, false);
    let coolTime = -1;
    for (let i = 0; i < 250; i++) {
      env.emplacements.update(dt, false);
      if (!aa.heat.overheated) {
        coolTime = (i + 1) * dt;
        break;
      }
    }
    expect(coolTime).toBeGreaterThanOrEqual(2.6);
    expect(coolTime).toBeLessThanOrEqual(3.4);

    // 3. Proximity airburst test: fire a shell passing 4.2 m beside chopper (< 6 m prox radius) -> bursts!
    env.explosions.length = 0;
    const passDir = new THREE.Vector3(4.2, 22 - 1.25, -75).normalize();
    env.emplacements.ordnance!.spawnAa(new THREE.Vector3(0, 1.25, 0), passDir);
    for (let i = 0; i < 30; i++) env.emplacements.ordnance!.update(0.02);
    expect(env.explosions.length).toBe(1);
    expect(env.explosions[0]!.at.distanceTo(chopper.position)).toBeLessThanOrEqual(AA_PROX_RADIUS + 0.5);

    // 3b. A shell passing 7 m beside the chopper (outside the 6 m fuze) does not burst on it.
    env.explosions.length = 0;
    const wideDir = new THREE.Vector3(7.0, 22 - 1.25, -75).normalize();
    env.emplacements.ordnance!.spawnAa(new THREE.Vector3(0, 1.25, 0), wideDir);
    for (let i = 0; i < 30; i++) env.emplacements.ordnance!.update(0.02);
    expect(env.explosions.filter(e => e.spec.source === 'emplacement_aa' && e.at.distanceTo(chopper.position) < 10).length).toBe(0);
    env.emplacements.ordnance!.clear();

    // 4. Max range self-destruct at 800 m when firing into open sky.
    env.fxExplosions.length = 0;
    env.emplacements.ordnance!.spawnAa(new THREE.Vector3(0, 1.25, 0), new THREE.Vector3(0, 0.8, 0.6).normalize());
    for (let i = 0; i < Math.ceil((AA_MAX_RANGE / AA_SHELL_SPEED + 0.3) / 0.02); i++) {
      env.emplacements.ordnance!.update(0.02);
    }
    expect(env.fxExplosions.length).toBeGreaterThanOrEqual(1);
  });

  it('GL mount fires 5 rps at 75 m/s with real drop, 3.5 m blast radius, 48-round belt, and 4 s can-swap reload', () => {
    const env = makeTestEnv();
    const gl = env.emplacements.place({ kind: 'gl', pos: new THREE.Vector3(), yaw: 0 });
    const ctrl = gl.controller!;
    gl.man(env.rig);

    let glShots = 0;
    const origSpawn = env.emplacements.ordnance!.spawnGl.bind(env.emplacements.ordnance!);
    vi.spyOn(env.emplacements.ordnance!, 'spawnGl').mockImplementation((origin, dir) => {
      glShots++;
      expect(dir.length()).toBeCloseTo(1, 3);
      return origSpawn(origin, dir);
    });

    // Fire for 2.0 s -> should fire ~10 rounds (5 rps ± 0.5) at GL_SPEED = 75 m/s with real drop.
    expect(GL_SPEED).toBe(75);
    env.setFire(true, true);
    for (let i = 0; i < 100; i++) env.emplacements.update(0.02, false);
    expect(glShots).toBeGreaterThanOrEqual(9);
    expect(glShots).toBeLessThanOrEqual(11);
    expect(ctrl.glAmmo).toBe(GL_BELT_SIZE - glShots);
    // Horizontal shot from ~1 m height at 75 m/s under gravity drops onto ground ~22–38 m downrange.
    expect(env.explosions.length).toBeGreaterThan(0);
    const firstLandingDist = Math.hypot(env.explosions[0]!.at.x, env.explosions[0]!.at.z);
    expect(firstLandingDist).toBeGreaterThan(15);
    expect(firstLandingDist).toBeLessThan(65);

    // Keep firing until belt hits 0 and triggers 4 s reload.
    for (let i = 0; i < 450 && !ctrl.glReloading; i++) {
      env.emplacements.update(0.02, false);
    }
    expect(glShots).toBe(GL_BELT_SIZE);
    expect(ctrl.glAmmo).toBe(0);
    expect(ctrl.glReloading).toBe(true);

    // Mid-reload (~1.5 s): feed cover should be open and ammo can lowered / swapped!
    env.setFire(false, false);
    for (let i = 0; i < 75; i++) env.emplacements.update(0.02, false); // 1.5 s
    expect(ctrl.rig.parts.feedCover!.rotation.x).toBeGreaterThan(0.5);

    // The swap takes the full 4 s: still reloading at 3.9 s, done by 4.04 s.
    for (let i = 0; i < 120; i++) env.emplacements.update(0.02, false); // 3.9 s in all
    expect(ctrl.glReloading).toBe(true);
    for (let i = 0; i < 7; i++) env.emplacements.update(0.02, false); // 4.04 s
    expect(ctrl.glReloading).toBe(false);
    expect(ctrl.glAmmo).toBe(GL_BELT_SIZE);
    expect(ctrl.rig.parts.feedCover!.rotation.x).toBeCloseTo(0, 3);

    // Verify landed grenade blast radius is 3.5 m.
    expect(env.explosions.length).toBeGreaterThan(0);
    expect(env.explosions[0]!.spec.radius).toBe(GL_BLAST_RADIUS);
  });

  it('models match target dimensions within ±15 %, stay under 60 combined draw calls, and support destruction + clear()', () => {
    const env = makeTestEnv();
    const kit = getEmplacementKit(env.ctx);

    const mortarRig = buildMortarModel(kit);
    const aaRig = buildAaModel(kit);
    const glRig = buildGlModel(kit);

    // Check mortar key dimensions (tube ~1.2 m, baseplate ~0.6 m).
    expect(MORTAR_TUBE_LEN).toBeGreaterThanOrEqual(1.2 * 0.85);
    expect(MORTAR_TUBE_LEN).toBeLessThanOrEqual(1.2 * 1.15);
    expect(MORTAR_BASEPLATE_DIAM).toBeGreaterThanOrEqual(0.6 * 0.85);
    expect(MORTAR_BASEPLATE_DIAM).toBeLessThanOrEqual(0.6 * 1.15);

    // Check GL receiver pivot height ~1.0 m (±15 %).
    expect(GL_PIVOT_Y).toBeGreaterThanOrEqual(0.85);
    expect(GL_PIVOT_Y).toBeLessThanOrEqual(1.15);

    // Count total visible meshes across all 3 emplacements (well under 60 draw calls budget!).
    let visibleMeshes = 0;
    for (const r of [mortarRig, aaRig, glRig]) {
      r.root.updateMatrixWorld(true);
      r.root.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh && obj.visible) {
          // Exclude hidden wreck subtree and hidden drop shell.
          let p: THREE.Object3D | null = obj;
          let vis = true;
          while (p) {
            if (!p.visible) { vis = false; break; }
            p = p.parent;
          }
          if (vis) visibleMeshes++;
        }
      });
    }
    expect(visibleMeshes).toBeGreaterThan(10);
    expect(visibleMeshes).toBeLessThan(60);

    // Destructibility + clear() restoration on all 3 kinds.
    const m = env.emplacements.place({ kind: 'mortar', pos: new THREE.Vector3(0, 0, 0), yaw: 0 });
    const a = env.emplacements.place({ kind: 'aa', pos: new THREE.Vector3(5, 0, 0), yaw: 0 });
    const g = env.emplacements.place({ kind: 'gl', pos: new THREE.Vector3(10, 0, 0), yaw: 0 });

    for (const emp of [m, a, g]) {
      expect(emp.destroyed).toBe(false);
      emp.damage(emp.maxHp + 50, 'rocket');
      expect(emp.destroyed).toBe(true);
      expect(emp.controller!.rig.wreck.visible).toBe(true);
      expect(emp.controller!.rig.turret.visible).toBe(false);
    }
    expect(env.liquidated).toContain('EMPLACED MORTAR');
    expect(env.liquidated).toContain('EMPLACED AA GUN');
    expect(env.liquidated).toContain('EMPLACED GL');

    env.emplacements.clear();
    for (const emp of [m, a, g]) {
      expect(emp.destroyed).toBe(false);
      expect(emp.hp).toBe(emp.maxHp);
      expect(emp.controller!.rig.wreck.visible).toBe(false);
      expect(emp.controller!.rig.turret.visible).toBe(true);
    }
  });

  it('draws the mortar landing ring round the target on its first update and follows a new range', () => {
    const scene = new THREE.Scene();
    const ring = new MortarLandingRing(scene);
    const ctx = { physics: {}, world: { nav: { groundHeight: () => 0 } } } as unknown as Ctx;
    const muzzle = new THREE.Vector3(0, 1.2, 0);
    const outer = () => (ring.group.children[0] as THREE.LineLoop).geometry.getAttribute('position');
    const centre = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
      let x = 0;
      let z = 0;
      for (let i = 0; i < attr.count; i++) {
        x += attr.getX(i);
        z += attr.getZ(i);
      }
      return [x / attr.count, z / attr.count];
    };
    for (const range of [85, 300]) {
      const target = new THREE.Vector3(0, 0, -range);
      ring.update(ctx, muzzle, target, new THREE.Vector3(0, 30, -range / 6), mortarFlightTime(range));
      expect(ring.group.visible).toBe(true);
      const [cx, cz] = centre(outer());
      expect(cx).toBeCloseTo(0, 3);
      expect(cz).toBeCloseTo(-range, 3);
      // Every point sits on the 8 m blast radius round the target.
      const a = outer();
      for (let i = 0; i < a.count; i++) {
        expect(Math.hypot(a.getX(i), a.getZ(i) + range)).toBeCloseTo(MORTAR_BLAST_RADIUS, 3);
      }
    }
    // The lines are rewritten in place, so they must not be culled by a stale bounding sphere.
    for (const line of ring.group.children) expect(line.frustumCulled).toBe(false);
  });
});

/**
 * Unit tests for Stage 1 Lane N4 — Friendly TIAMAT Sector Leash, 45 m Juggernaut Takedown Cue,
 * Haul Ramp Farewell, Exfil Wave, and Slurry Trench Boundary Guard (`src/campaign/sump/tiamatSector.ts`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { TiamatAlly, TIAMAT_STATS, type TiamatAction } from '../../allies/tiamat/controller';
import { TiamatModel } from '../../allies/tiamat/model';
import type { Ctx, DamageInfo } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import type { Foe, Soldier } from '../../enemies/outpost/soldier';
import { ModelMaterials } from '../../progression/modelkit';
import {
  EAST_RIM,
  FACE,
  HAUL_RAMP,
  LV,
  SLURRY_TRENCH,
  SUMP_RIM_ANCHORS,
  SUMP_RIM_PLACES,
  TIAMAT_LEAP,
  TIAMAT_LEASH,
} from '../../world/map/sumpRim/plan';
import { SUMP_SIGNALS, type SumpSignalName } from './ids';
import {
  buildTiamatExfilWavePose,
  computeWreckFlipVelocity,
  enforceSlurryTrenchBoundary,
  planYawToTiamatYaw,
  SLURRY_TRENCH_GUARD,
  SumpTiamatSector,
  TIAMAT_SECTOR_CONFIG,
  tiamatEastHold,
  tiamatExfilWave,
  tiamatLeapJuggernaut,
  tiamatRampFarewell,
  vec3FromPlan,
} from './tiamatSector';

// ---- Minimal Sump Rim Test Harness -----------------------------------------------------------------------------

interface FakeEnemy {
  uid: number;
  alive: boolean;
  health: number;
  maxHealth: number;
  armor: number;
  isBoss: boolean;
  dyingKind: 'none' | 'crash' | 'boss';
  pinned: boolean;
  carried: boolean;
  downed: boolean;
  entrance: string;
  airborne: boolean;
  verticalSpeed: number;
  yaw: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  push: THREE.Vector3;
  def: { id: string; boss?: unknown };
  char: { root: THREE.Group };
}

function makeMaterials(scene: THREE.Scene): ModelMaterials {
  const ctx = {
    render: {
      scene,
      materials: { patch: <T>(m: T): T => m },
    },
  } as unknown as Ctx;
  return new ModelMaterials(ctx);
}

function makeEnemy(
  uid: number,
  x: number,
  y: number,
  z: number,
  opts?: Partial<FakeEnemy>,
): FakeEnemy {
  const pos = new THREE.Vector3(x, y, z);
  const root = new THREE.Group();
  root.position.copy(pos);
  return {
    uid,
    alive: true,
    health: 160,
    maxHealth: 160,
    armor: 0,
    isBoss: false,
    dyingKind: 'none',
    pinned: false,
    carried: false,
    downed: false,
    entrance: 'none',
    airborne: false,
    verticalSpeed: 0,
    yaw: 0,
    position: pos,
    velocity: new THREE.Vector3(),
    push: new THREE.Vector3(),
    def: { id: 'trooper' },
    char: { root },
    ...opts,
  };
}

function makeJuggernaut(uid: number, x: number, y: number, z: number): FakeEnemy {
  return makeEnemy(uid, x, y, z, {
    health: 900,
    maxHealth: 900,
    isBoss: true,
    def: { id: 'juggernaut', boss: {} },
  });
}

function makeSumpRimHarness() {
  const scene = new THREE.Scene();
  const materials = makeMaterials(scene);
  const alive: FakeEnemy[] = [];
  const appliedDamage: Array<{ enemy: FakeEnemy; info: DamageInfo }> = [];
  const blasts: Array<{ at: THREE.Vector3; source: string; selfDamage: number; kind?: string }> = [];
  const tracers: Array<{ from: THREE.Vector3; to: THREE.Vector3; kind: string }> = [];
  const explosions: Array<{ at: THREE.Vector3; kind?: string; radius?: number }> = [];
  const sounds: string[] = [];
  const registeredTargets = new Set<unknown>();
  const outpostSoldiers: Array<{ e: { id: string; position: THREE.Vector3 }; foe: Foe | null }> = [];
  const alliesHost: {
    extraFoeProvider: ((soldier: Soldier) => Foe | null) | null;
    shootableProvider: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
      distance: number;
      point: THREE.Vector3;
      normal: THREE.Vector3;
      headshot: boolean;
      weakspot?: boolean;
      hit: (damage: number, point: THREE.Vector3, dir: THREE.Vector3, source: string, headshot: boolean) => void;
    } | null) | null;
    blastReceiver: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null;
  } = {
    extraFoeProvider: null,
    shootableProvider: null,
    blastReceiver: null,
  };

  const time = { elapsed: 0, dt: 1 / 60, playerDt: 1 / 60 };

  // Matches Sump Rim terrain height: East Rim is y = +6, Trench floor is -9, Player Lane & Lip are y = 0
  const groundHeight = (x: number, _y: number, z: number): number => {
    if (x >= EAST_RIM.x0 && z >= EAST_RIM.z0 && z <= EAST_RIM.z1) {
      return EAST_RIM.y;
    }
    if (x > SLURRY_TRENCH.x0 && x < SLURRY_TRENCH.x1 && z >= SLURRY_TRENCH.z0 && z <= SLURRY_TRENCH.z1) {
      return SLURRY_TRENCH.floorY;
    }
    return LV.ground;
  };

  const ctx = {
    time,
    allies: alliesHost,
    events: { emit: vi.fn() },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000),
      renderer: { domElement: { height: 1080 } },
      height: 1080,
      lights: { flash: vi.fn() },
      decals: { add: vi.fn() },
    },
    player: {
      alive: true,
      position: new THREE.Vector3(-12, 0, 56),
      eye: new THREE.Vector3(-12, 1.7, 56),
      velocity: new THREE.Vector3(),
    },
    camera: { addTrauma: vi.fn() },
    world: { nav: { groundHeight } },
    physics: { raycastInto: () => false },
    hud: {
      follow: vi.fn(() => vi.fn()),
      feed: vi.fn(),
    },
    audio: {
      play: vi.fn((id: string) => { sounds.push(id); }),
      startLoop: vi.fn((id: string) => {
        sounds.push(id);
        return { stop: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), setVolume: vi.fn() };
      }),
    },
    fx: {
      ring: vi.fn(),
      smoke: vi.fn(),
      sparks: vi.fn(),
      embers: vi.fn(),
      muzzleFlash: vi.fn(),
      vaporRing: vi.fn(),
      shellCasing: vi.fn(),
      tracer: vi.fn((from: THREE.Vector3, to: THREE.Vector3, kind: string) => {
        tracers.push({ from: from.clone(), to: to.clone(), kind });
      }),
      explosion: vi.fn((at: THREE.Vector3, opts?: { kind?: string; radius?: number }) => {
        explosions.push({ at: at.clone(), kind: opts?.kind, radius: opts?.radius });
      }),
      beam: vi.fn(),
      heatShimmer: vi.fn(),
      arc: vi.fn(),
      inhale: vi.fn(),
    },
    combat: {
      explode: vi.fn((at: THREE.Vector3, spec: { source: string; selfDamage?: number; kind?: string }) => {
        blasts.push({
          at: at.clone(),
          source: spec.source,
          selfDamage: spec.selfDamage ?? 1,
          kind: spec.kind,
        });
      }),
    },
    enemies: {
      alive,
      outpost: { soldiers: outpostSoldiers },
      query: (center: THREE.Vector3, radius: number, out: FakeEnemy[]) => {
        let n = 0;
        const rSq = radius * radius;
        for (const e of alive) {
          if (e.alive && e.position.distanceToSquared(center) <= rSq) {
            out[n++] = e;
          }
        }
        return n;
      },
      raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        let best: { enemy: FakeEnemy; distance: number; point: THREE.Vector3 } | null = null;
        for (const e of alive) {
          if (!e.alive) continue;
          const center = new THREE.Vector3(e.position.x, e.position.y + 1, e.position.z);
          const to = center.clone().sub(origin);
          const proj = to.dot(dir);
          if (proj <= 0 || proj > maxDist) continue;
          const closest = origin.clone().addScaledVector(dir, proj);
          if (closest.distanceTo(center) < 1.35) {
            if (!best || proj < best.distance) best = { enemy: e, distance: proj, point: closest };
          }
        }
        return best;
      },
      applyDamage: (e: FakeEnemy, info: DamageInfo) => {
        appliedDamage.push({
          enemy: e,
          info: { ...info, point: info.point.clone(), dir: info.dir.clone() },
        });
        e.health -= info.amount;
        const killed = e.health <= 0;
        if (killed) e.alive = false;
        return { applied: info.amount, killed };
      },
      afflict: vi.fn(),
      vehicles: {
        live: [],
        wrecks: [],
        registerFriendlyTarget: (t: unknown) => registeredTargets.add(t),
        unregisterFriendlyTarget: (t: unknown) => registeredTargets.delete(t),
      },
    },
  } as unknown as Ctx;

  const tiamat = new TiamatAlly(ctx, materials);

  const step = (dt: number, onTick?: () => void): void => {
    time.dt = dt;
    time.playerDt = dt;
    time.elapsed += dt;
    tiamat.update(dt);
    onTick?.();
  };

  return {
    ctx,
    scene,
    materials,
    tiamat,
    alive,
    appliedDamage,
    blasts,
    tracers,
    explosions,
    sounds,
    alliesHost,
    time,
    step,
  };
}

// ---- Test Suites -----------------------------------------------------------------------------------------------

describe('Stage 1 Lane N4 — Sump TIAMAT Sector Configuration & Purely Friendly Invariant', () => {
  it('derives all canonical anchors & bounds cleanly from sumpRim/plan.ts with correct yaw conversion', () => {
    expect(TIAMAT_SECTOR_CONFIG.eastAnchor).toEqual(SUMP_RIM_ANCHORS.tiamat_east_anchor.at);
    expect(TIAMAT_SECTOR_CONFIG.leashRadius).toBe(TIAMAT_LEASH);
    expect(TIAMAT_SECTOR_CONFIG.leapFrom).toEqual(SUMP_RIM_PLACES.tiamatLeapFrom.at);
    expect(TIAMAT_SECTOR_CONFIG.leapTarget).toEqual(SUMP_RIM_ANCHORS.tiamat_leap_target.at);
    expect(TIAMAT_SECTOR_CONFIG.leapPeakY).toBe(TIAMAT_LEAP.apexY);
    expect(TIAMAT_SECTOR_CONFIG.rampOverlook).toEqual(SUMP_RIM_PLACES.tiamatRampOverlook.at);

    // Strictly East of both SLURRY_TRENCH.denyX (31) and EAST_RIM.x0 (40)
    expect(TIAMAT_SECTOR_CONFIG.eastMinX).toBeGreaterThan(SLURRY_TRENCH.denyX);
    expect(TIAMAT_SECTOR_CONFIG.eastMinX).toBeGreaterThan(EAST_RIM.x0);
    // Still contains both leap takeoff (x=42) and ramp overlook (x=44)
    expect(TIAMAT_SECTOR_CONFIG.leapFrom[0]).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX);
    expect(TIAMAT_SECTOR_CONFIG.rampOverlook[0]).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX);

    // Yaw convention conversion: plan West (+PI/2) -> TiamatAlly West (-PI/2, forward = -X)
    const westYaw = planYawToTiamatYaw(FACE.west);
    expect(Math.sin(westYaw)).toBeCloseTo(-1, 5);
    expect(Math.cos(westYaw)).toBeCloseTo(0, 5);

    // Plan North (0) -> TiamatAlly North (PI, forward = -Z)
    const northYaw = planYawToTiamatYaw(FACE.north);
    expect(Math.sin(northYaw)).toBeCloseTo(0, 5);
    expect(Math.cos(northYaw)).toBeCloseTo(-1, 5);
  });

  it('keeps TIAMAT 100% purely friendly: untargetable by player shots/blasts, unkillable by enemy surges, never escorts player', () => {
    const h = makeSumpRimHarness();
    const hold = tiamatEastHold(h.tiamat, { deployIfNeeded: true });

    expect(h.tiamat.deployed).toBe(true);
    expect(h.tiamat.isPurelyFriendly).toBe(true);
    expect(h.tiamat.health).toBe(TIAMAT_STATS.maxHealth);

    // 1. Player direct hitscan aimed straight at TIAMAT's chest & head returns null (untargetable!)
    const shootOrigin = h.tiamat.position.clone().add(new THREE.Vector3(-14, 2.8, 0));
    const shootDir = new THREE.Vector3(1, 0, 0);
    expect(h.alliesHost.shootableProvider).not.toBeNull();
    expect(h.alliesHost.shootableProvider!(shootOrigin, shootDir, 60)).toBeNull();

    // 2. Direct player blast at TIAMAT's feet deals 0 damage
    h.alliesHost.blastReceiver!(h.tiamat.position.clone(), 12, 9999, 'rocket');
    expect(h.tiamat.health).toBe(TIAMAT_STATS.maxHealth);
    expect(h.tiamat.alive).toBe(true);

    // 3. Enemy infantry / RPG hits via extraFoeProvider still register visually (sparks), but deal 0 net HP loss
    const fakeSoldier = {
      e: { id: 'trooper', position: new THREE.Vector3(76, 6, 40) },
      foe: null,
    } as unknown as Soldier;
    const foe = h.alliesHost.extraFoeProvider!(fakeSoldier);
    expect(foe).not.toBeNull();
    const attackerPos = new THREE.Vector3(76, 6, 40);
    for (let i = 0; i < 30; i++) {
      foe!.shotAt(attackerPos, 180, 0, 'enemy_rifle');
    }
    foe!.blast(h.tiamat.position.clone(), 8, 950, 0.05, 'enemy_rpg');
    for (let i = 0; i < 6; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
    }
    expect(h.tiamat.health).toBe(TIAMAT_STATS.maxHealth);
    expect(h.tiamat.alive).toBe(true);

    // 4. Player moves all over the West lane & underground — TIAMAT never crosses trench or escorts player
    h.ctx.player.position.set(-40, -18, -50);
    for (let i = 0; i < 180; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
      expect(h.tiamat.position.x).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX - 0.01);
      expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    }

    hold.release();
  });
});

describe('Stage 1 Lane N4 — tiamatEastHold (26 m East Rim Leash & Fire Support)', () => {
  it('holds strictly inside 26 m of tiamat_east_anchor at y +6 and East of SLURRY_TRENCH.denyX while firing minigun, pulse bursts, and mortar salvos', () => {
    const h = makeSumpRimHarness();
    const anchor = vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastAnchor);
    const hold = tiamatEastHold(h.tiamat, {
      deployIfNeeded: true,
      allowCrossTrenchSupport: true,
    });

    // Spawn East Rim surge enemies and an enemy across the trench in the player's lane
    const surge1 = makeEnemy(1, 74, EAST_RIM.y, 68, { health: 4000, maxHealth: 4000 });
    const surge2 = makeEnemy(2, 70, EAST_RIM.y, 12, { health: 4000, maxHealth: 4000 });
    const laneTrooper = makeEnemy(3, 6, LV.ground, 40, { health: 4000, maxHealth: 4000 });
    h.alive.push(surge1, surge2, laneTrooper);

    const seenActions = new Set<TiamatAction>();
    let maxDistFromAnchor = 0;
    let minObservedX = Infinity;

    // Fire an explicit surge mortar salvo onto East Rim surge 1 first, then run 12 s of combat
    hold.fireSurgeMortarSalvo(1, true);
    for (let i = 0; i < 360; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
      seenActions.add(h.tiamat.status.action);

      const d = Math.hypot(h.tiamat.position.x - anchor.x, h.tiamat.position.z - anchor.z);
      if (d > maxDistFromAnchor) maxDistFromAnchor = d;
      if (h.tiamat.position.x < minObservedX) minObservedX = h.tiamat.position.x;

      expect(h.tiamat.position.y).toBeCloseTo(EAST_RIM.y, 1);
      expect(h.tiamat.position.x).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX - 0.05);
      expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    }

    // Order a second mortar salvo onto East Rim surge 2
    hold.fireSurgeMortarSalvo(2, true);
    for (let i = 0; i < 90; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
      seenActions.add(h.tiamat.status.action);
    }

    expect(maxDistFromAnchor).toBeLessThanOrEqual(TIAMAT_LEASH + 0.1);
    expect(minObservedX).toBeGreaterThan(SLURRY_TRENCH.denyX);

    // Must have fired mortar howitzer barrage AND rotated through his East Rim arsenal (minigun / red pulse / howitzer)
    const firedHowitzer = seenActions.has('howitzer_barrage_windup')
      || seenActions.has('howitzer_barrage_fire')
      || seenActions.has('howitzer_aim')
      || seenActions.has('howitzer_fire');
    const firedVulcan = seenActions.has('vulcan_windup') || seenActions.has('vulcan_fire');
    const firedRedPulse = seenActions.has('palm_charge')
      || seenActions.has('palm_blast_release')
      || h.tracers.some((t) => t.kind === 'tiamat_palm');

    expect(firedHowitzer).toBe(true);
    expect(firedVulcan || firedRedPulse).toBe(true);
    expect(h.appliedDamage.length + h.blasts.length).toBeGreaterThan(0);

    // Never autonomously leaps out of his sector
    expect(seenActions.has('leap_air')).toBe(false);

    hold.release();
    expect(hold.active).toBe(false);
    expect(h.tiamat.getSectorConstraint()).toBeNull();
  });

  it('respects setAllowCrossTrenchSupport(false) so TIAMAT ignores West-bank enemies when muted', () => {
    const h = makeSumpRimHarness();
    const hold = tiamatEastHold(h.tiamat, {
      deployIfNeeded: true,
      allowCrossTrenchSupport: false,
      patrolWhenIdle: false,
    });

    // Only enemy is across the trench on the West Lip (like Juggernaut #1 during the player's duel)
    const jugg1 = makeJuggernaut(10, -14, LV.ground, 38);
    h.alive.push(jugg1);

    for (let i = 0; i < 120; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
    }

    // TIAMAT holds fire against West-bank target while cross-trench support is disabled
    expect(h.appliedDamage.length).toBe(0);
    expect(h.blasts.length).toBe(0);
    expect(jugg1.health).toBe(900);

    // Re-enabling cross-trench fire support lets TIAMAT engage long-range without crossing `SLURRY_TRENCH.denyX`
    hold.setAllowCrossTrenchSupport(true);
    for (let i = 0; i < 180; i++) {
      h.step(1 / 30, () => hold.update(1 / 30));
      expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    }
    expect(h.appliedDamage.length + h.blasts.length + h.tracers.length).toBeGreaterThan(0);

    hold.release();
  });
});

describe('Stage 1 Lane N4 — tiamatLeapJuggernaut (45 m Arc, Crater Slam, Rip #2, Roar & Return)', () => {
  it('lifts leash, arcs 45 m at peak y +19 m over the 18 m trench, slams and rips Juggernaut #2, emits sump:tiamat_rip_done, leaves Juggernaut #1 alive, roars, and leaps back to East Rim leash', () => {
    const h = makeSumpRimHarness();
    const leapFrom = vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapFrom);
    const leapTarget = vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapTarget);
    const eastAnchor = vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastAnchor);

    // Start TIAMAT on the East Rim takeoff lip under East Hold
    h.tiamat.deploy(leapFrom, TIAMAT_SECTOR_CONFIG.eastIdleYaw);
    const initialHold = tiamatEastHold(h.tiamat);
    expect(h.tiamat.getSectorConstraint()).not.toBeNull();
    initialHold.release();

    // Place Juggernaut #2 at `tiamat_leap_target` and Juggernaut #1 across the Lip for the player
    const jugg2 = makeJuggernaut(2, leapTarget.x, leapTarget.y, leapTarget.z);
    const jugg1 = makeJuggernaut(1, -18, LV.ground, 20);
    h.alive.push(jugg1, jugg2);

    const events: string[] = [];
    const signals: SumpSignalName[] = [];
    let slamAt: THREE.Vector3 | null = null;
    let rippedTarget: Enemy | null = null;

    const seq = tiamatLeapJuggernaut(h.tiamat, jugg2 as unknown as Enemy, {
      onLeapStart: () => events.push('leap_start'),
      onSlamImpact: (at) => {
        slamAt = at;
        events.push('slam_impact');
      },
      onJuggernautRip: (j) => {
        rippedTarget = j;
        events.push('jugg_rip');
      },
      onRoar: () => events.push('roar'),
      onReturnLeapStart: () => events.push('return_leap'),
      onSignal: (sig) => signals.push(sig),
      onComplete: () => events.push('complete'),
    });

    // Distance matches canonical ~45 m jump across the 18 m Slurry Trench
    expect(seq.leapDistance).toBeCloseTo(TIAMAT_LEAP.length, 0);
    expect(h.tiamat.getSectorConstraint()).toBeNull();
    expect(h.tiamat.isPurelyFriendly).toBe(true);

    const phasesSeen = new Set<string>([seq.phase]);
    const actionsSeen = new Set<TiamatAction>();
    let observedInTrenchAir = false;

    for (let i = 0; i < 420 && !seq.done; i++) {
      h.step(1 / 30, () => seq.update(1 / 30));
      phasesSeen.add(seq.phase);
      actionsSeen.add(h.tiamat.status.action);
      if (
        h.tiamat.status.action === 'leap_air'
        && h.tiamat.position.x > SLURRY_TRENCH.x0
        && h.tiamat.position.x < SLURRY_TRENCH.x1
        && h.tiamat.position.y > 12
      ) {
        observedInTrenchAir = true;
      }
    }

    // Completed full sequence cleanly
    expect(seq.done).toBe(true);
    expect(seq.phase).toBe('done');
    expect(events).toEqual([
      'leap_start',
      'slam_impact',
      'jugg_rip',
      'roar',
      'return_leap',
      'complete',
    ]);

    // Parabolic arc cleared the 18 m Slurry Trench at peak y ≈ +19 m
    expect(observedInTrenchAir).toBe(true);
    expect(seq.peakYReached).toBeGreaterThanOrEqual(TIAMAT_LEAP.apexY - 0.5);
    expect(seq.peakYReached).toBeLessThanOrEqual(TIAMAT_LEAP.apexY + 0.6);

    // Slam landed at `tiamat_leap_target` with friendly-safe shockwave (`selfDamage: 0`)
    expect(slamAt).not.toBeNull();
    expect(Math.hypot(slamAt!.x - leapTarget.x, slamAt!.z - leapTarget.z)).toBeLessThan(1.0);
    expect(h.blasts.some((b) => b.source === 'ally_tiamat_melee' && b.kind === 'howitzer' && b.selfDamage === 0)).toBe(true);

    // Overhead rip executed cleanly on Juggernaut #2, emitting `sump:tiamat_rip_done`, leaving Juggernaut #1 alive
    expect(seq.ripExecuted).toBe(true);
    expect(rippedTarget).toBe(jugg2);
    expect(signals).toEqual([SUMP_SIGNALS.tiamatRipDone]);
    expect(actionsSeen.has('jugg_rip_lift')).toBe(true);
    expect(actionsSeen.has('jugg_rip_tear')).toBe(true);
    expect(actionsSeen.has('taunt_chestbeat')).toBe(true);
    expect(jugg2.alive).toBe(false);
    expect(jugg2.dyingKind).toBe('none');
    expect(h.appliedDamage.some((d) => d.enemy === jugg2 && d.info.source === 'ally_tiamat_rip')).toBe(true);
    expect(jugg1.alive).toBe(true);
    expect(jugg1.health).toBe(900);

    // Returned back across the trench onto the elevated East Rim and re-engaged his 26 m sector leash
    expect(seq.returnHold).not.toBeNull();
    expect(seq.returnHold!.active).toBe(true);
    expect(h.tiamat.getSectorConstraint()).not.toBeNull();
    expect(h.tiamat.position.x).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX - 0.05);
    expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    expect(h.tiamat.position.y).toBeCloseTo(EAST_RIM.y, 1);
    expect(Math.hypot(h.tiamat.position.x - eastAnchor.x, h.tiamat.position.z - eastAnchor.z)).toBeLessThanOrEqual(
      TIAMAT_LEASH + 0.1,
    );
    expect(h.tiamat.isPurelyFriendly).toBe(true);
  });
});

describe('Stage 1 Lane N4 — tiamatRampFarewell (Haul Ramp Overlook, Wreck-Flip & Roar)', () => {
  it('computes accurate ballistic velocity from tiamatWreck to tiamatWreckLands', () => {
    const origin = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckOrigin);
    const landing = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckLands);
    const flightT = 2.1;
    const gravity = 19;
    const vel = computeWreckFlipVelocity(origin, landing, flightT, gravity);

    // Ballistic integration x(t) = x0 + vx*t, y(t) = y0 + vy*t - 0.5*g*t^2
    const endX = origin.x + vel.x * flightT;
    const endY = origin.y + vel.y * flightT - 0.5 * gravity * flightT * flightT;
    const endZ = origin.z + vel.z * flightT;

    expect(endX).toBeCloseTo(landing.x, 3);
    expect(endY).toBeCloseTo(landing.y, 3);
    expect(endZ).toBeCloseTo(landing.z, 3);
    expect(vel.x).toBeLessThan(0); // Hurls West into the Sump pit
  });

  it('marches to tiamatRampOverlook strictly East of SLURRY_TRENCH.denyX, waits for the Council cue, flips wreck, roars, and holds fire', () => {
    const h = makeSumpRimHarness();
    const startPos = vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastAnchor);
    h.tiamat.deploy(startPos, TIAMAT_SECTOR_CONFIG.eastIdleYaw);

    // Place an enemy nearby to verify holdFire keeps TIAMAT non-combat during the farewell dialogue
    h.alive.push(makeEnemy(50, 56, EAST_RIM.y, -4, { health: 500, maxHealth: 500 }));

    let arrivedAt: THREE.Vector3 | null = null;
    let flippedVel: THREE.Vector3 | null = null;
    let roaredCount = 0;
    let completed = false;

    const farewell = tiamatRampFarewell(h.tiamat, {
      waitForCue: true,
      onArrive: (at) => { arrivedAt = at; },
      onWreckFlip: (vel) => { flippedVel = vel; },
      onRoar: () => { roaredCount++; },
      onComplete: () => { completed = true; },
    });

    // March from `tiamat_east_anchor` [62, 6, 40] to `tiamatRampOverlook` [44, 6, -9]
    for (let i = 0; i < 360 && !farewell.arrived; i++) {
      h.step(1 / 30, () => farewell.update(1 / 30));
      expect(h.tiamat.position.x).toBeGreaterThanOrEqual(TIAMAT_SECTOR_CONFIG.eastMinX - 0.05);
      expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    }

    expect(farewell.arrived).toBe(true);
    expect(arrivedAt).not.toBeNull();
    expect(farewell.phase).toBe('waiting');
    expect(farewell.wreckFlipped).toBe(false);
    expect(h.appliedDamage.length).toBe(0);
    expect(Math.hypot(h.tiamat.position.x - farewell.overlook.x, h.tiamat.position.z - farewell.overlook.z)).toBeLessThan(2.5);

    // Trigger farewell cue on the Council's 40-year / 400-credit amortization punchline
    farewell.triggerFarewellCue();
    expect(farewell.phase).toBe('wreck_flip');
    expect(farewell.wreckFlipped).toBe(true);
    expect(flippedVel).not.toBeNull();
    expect(flippedVel!.x).toBeLessThan(0);

    const actions = new Set<TiamatAction>();
    for (let i = 0; i < 240 && !completed; i++) {
      h.step(1 / 30, () => farewell.update(1 / 30));
      actions.add(h.tiamat.status.action);
      expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    }

    expect(actions.has('melee_windup') || actions.has('melee_sweep')).toBe(true);
    expect(actions.has('taunt_chestbeat')).toBe(true);
    expect(farewell.roared).toBe(true);
    expect(roaredCount).toBe(1);
    expect(completed).toBe(true);
    expect(farewell.phase).toBe('holding');
    expect(h.appliedDamage.length).toBe(0);
  });
});

describe('Stage 1 Lane N4 — tiamatExfilWave & buildTiamatExfilWavePose (Section 20 Extraction)', () => {
  it('drives a standalone TiamatModel prop waving goodbye and tracking the ascending Packmule overhead', () => {
    const scene = new THREE.Scene();
    const materials = makeMaterials(scene);
    const model = new TiamatModel(materials);
    scene.add(model.root);

    const wave = tiamatExfilWave({ talking: true });
    const packmule = new THREE.Vector3(0, 38, -24);

    const poseTalking = wave.applyToModel(model, 0.25, packmule);
    expect(model.root.visible).toBe(true);
    expect(poseTalking.clawAction).toBe('taunt_beckon');
    expect(poseTalking.howitzerDeploy).toBe(0);
    expect(poseTalking.vulcanSpinRate).toBe(0);
    expect(poseTalking.headPitch).toBeGreaterThan(0.2);
    expect(poseTalking.jawOpen).toBeGreaterThan(0.45);
    expect(Number.isFinite(model.root.rotation.y)).toBe(true);

    // Silence jaw when closing voice line ends while continuing to wave
    wave.setTalking(false);
    const poseSilent = buildTiamatExfilWavePose(1.0, wave.position, wave.yaw, packmule, false);
    expect(poseSilent.clawAction).toBe('taunt_beckon');
    expect(poseSilent.jawOpen).toBeLessThan(0.4);
  });

  it('drives a live TiamatAlly in purely friendly hold-fire wave mode on the Rim lip', () => {
    const h = makeSumpRimHarness();
    h.tiamat.deploy(vec3FromPlan(TIAMAT_SECTOR_CONFIG.rampOverlook), TIAMAT_SECTOR_CONFIG.rampOverlookYaw);

    const wave = tiamatExfilWave();
    const packmule = new THREE.Vector3(-4, 44, -24);

    for (let i = 0; i < 45; i++) {
      h.step(1 / 30, () => wave.applyToAlly(h.tiamat, 1 / 30, packmule));
    }

    expect(h.tiamat.isPurelyFriendly).toBe(true);
    expect(h.tiamat.getSectorConstraint()?.holdFire).toBe(true);
    expect(h.tiamat.status.action).toBe('taunt_beckon');
    expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
  });
});

describe('Stage 1 Lane N4 — enforceSlurryTrenchBoundary & SumpTiamatSector Coordinator', () => {
  it('blocks player dash + double-jump past SLURRY_TRENCH.denyX and rescues drops into the 18 m trench', () => {
    // 1. Player attempting full dash + double-jump eastward across the 18 m Slurry Trench
    const dashingPlayer = {
      position: new THREE.Vector3(SLURRY_TRENCH.denyX + 4.0, 5.5, 42),
      velocity: new THREE.Vector3(24, 9, 0),
    };
    const dashResult = enforceSlurryTrenchBoundary(dashingPlayer, { side: 'player' });
    expect(dashResult.clamped).toBe(true);
    expect(dashResult.rescued).toBe(false);
    expect(dashingPlayer.position.x).toBeLessThanOrEqual(SLURRY_TRENCH.denyX);
    expect(dashingPlayer.velocity.x).toBe(0);

    // 2. Player dropping below the west lip into the -9 m slurry pit gets rescued onto the west bank
    const fallingPlayer = {
      position: new THREE.Vector3(SLURRY_TRENCH.x0 + 4.5, -3.5, 42),
      velocity: new THREE.Vector3(6, -14, 0),
    };
    const rescueResult = enforceSlurryTrenchBoundary(fallingPlayer, { side: 'player' });
    expect(rescueResult.clamped).toBe(true);
    expect(rescueResult.rescued).toBe(true);
    expect(fallingPlayer.position.x).toBeCloseTo(SLURRY_TRENCH_GUARD.playerSafeBankX, 3);
    expect(fallingPlayer.position.y).toBeGreaterThan(LV.ground);
    expect(fallingPlayer.velocity.y).toBe(0);

    // 3. Outside the Slurry Trench Z span (e.g. descending past Haul Ramp underground), player is NOT clamped
    const undergroundPlayer = {
      position: new THREE.Vector3(38, -20, HAUL_RAMP.z0 - 15),
      velocity: new THREE.Vector3(5, -2, -6),
    };
    const outsideResult = enforceSlurryTrenchBoundary(undergroundPlayer, { side: 'player' });
    expect(outsideResult.clamped).toBe(false);
    expect(undergroundPlayer.position.x).toBe(38);
  });

  it('keeps TIAMAT East of SLURRY_TRENCH.denyX unless allowScriptedCrossing is explicitly set', () => {
    const tiamatActor = {
      position: new THREE.Vector3(SLURRY_TRENCH.denyX - 3, 2, 40),
      velocity: new THREE.Vector3(-12, -5, 0),
    };

    // Blocked by default
    const blocked = enforceSlurryTrenchBoundary(tiamatActor, { side: 'tiamat' });
    expect(blocked.clamped).toBe(true);
    expect(blocked.rescued).toBe(true);
    expect(tiamatActor.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);
    expect(tiamatActor.position.x).toBeGreaterThan(EAST_RIM.x0);
    expect(tiamatActor.position.y).toBe(EAST_RIM.y);

    // Allowed ONLY during the scripted 45 m leap crossing
    const leapingActor = {
      position: new THREE.Vector3(28, 18.5, 20),
      velocity: new THREE.Vector3(-34, 2, -16),
    };
    const allowed = enforceSlurryTrenchBoundary(leapingActor, {
      side: 'tiamat',
      allowScriptedCrossing: true,
    });
    expect(allowed.clamped).toBe(false);
    expect(leapingActor.position.x).toBe(28);
  });

  it.each([0, 0.5, 2.5])('says nothing of a deployment round the Lip film, however far in it is skipped (%s s)', seconds => {
    const h = makeSumpRimHarness();
    const sector = new SumpTiamatSector(h.tiamat);
    const feed = vi.spyOn(h.ctx.hud, 'feed');
    sector.dropFromOrbit(new THREE.Vector3(-55, 86, -96), new THREE.Vector3(3.5, 0, 1.5), 2.45, null);
    for (let t = 0; t < seconds; t += 1 / 30) h.step(1 / 30, () => sector.update(1 / 30));
    h.tiamat.dismiss(true);
    sector.startWatchStandoff();
    expect(h.tiamat.deployed).toBe(true);
    expect(feed.mock.calls.filter(([text]) => String(text).includes('DEPLOYED'))).toEqual([]);
  });

  it('orchestrates full Part 1 -> Section 20 lifecycle through SumpTiamatSector with automatic trench guard', () => {
    const h = makeSumpRimHarness();
    const sector = new SumpTiamatSector(h.tiamat);
    const player = {
      position: new THREE.Vector3(35, 3, 40),
      velocity: new THREE.Vector3(18, 4, 0),
    };

    // Phase 1: East Hold
    sector.startEastHold({ deployIfNeeded: true });
    expect(sector.currentMode).toBe('east_hold');
    expect(sector.isCrossingTrench).toBe(false);

    h.step(1 / 30, () => sector.update(1 / 30, player));
    expect(player.position.x).toBeLessThanOrEqual(SLURRY_TRENCH.denyX);
    expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);

    // Phase 2: Scripted 45 m Leap & Juggernaut #2 Takedown (auto-returns to `east_hold` on completion)
    h.tiamat.position.copy(vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapFrom));
    const jugg2 = makeJuggernaut(99, TIAMAT_SECTOR_CONFIG.leapTarget[0], TIAMAT_SECTOR_CONFIG.leapTarget[1], TIAMAT_SECTOR_CONFIG.leapTarget[2]);
    h.alive.push(jugg2);

    const signals: SumpSignalName[] = [];
    sector.triggerLeapJuggernaut(jugg2 as unknown as Enemy, {
      onSignal: (s) => signals.push(s),
    });
    expect(sector.currentMode).toBe('leap_juggernaut');
    expect(sector.isCrossingTrench).toBe(true);

    for (let i = 0; i < 420 && sector.currentMode === 'leap_juggernaut'; i++) {
      h.step(1 / 30, () => sector.update(1 / 30, player));
    }
    expect(sector.currentMode).toBe('east_hold');
    expect(sector.isCrossingTrench).toBe(false);
    expect(signals).toContain(SUMP_SIGNALS.tiamatRipDone);
    expect(h.tiamat.position.x).toBeGreaterThan(SLURRY_TRENCH.denyX);

    // Phase 3: Haul Ramp Farewell
    sector.startRampFarewell({ instantMove: true, waitForCue: false });
    expect(sector.currentMode).toBe('ramp_farewell');
    expect(sector.isCrossingTrench).toBe(false);
    h.step(1 / 30, () => sector.update(1 / 30, player));
    expect(sector.rampFarewell?.wreckFlipped).toBe(true);

    // Phase 4: Section 20 Exfil Wave
    sector.startExfilWave();
    expect(sector.currentMode).toBe('exfil_wave');
    h.step(1 / 30, () => sector.update(1 / 30, undefined, new THREE.Vector3(0, 42, -24)));
    expect(h.tiamat.isPurelyFriendly).toBe(true);
    expect(h.tiamat.status.action).toBe('taunt_beckon');
  });
});

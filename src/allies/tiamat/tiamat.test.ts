/**
 * Unit tests for **TIAMAT** — Council Annihilation Engine (`src/allies/tiamat/`):
 *   - Bespoke 3D model hierarchy, twin distinct eye-beam sockets, 105 mm shoulder howitzer,
 *     30 mm arm vulcan, siege grab claw, left-palm crimson Lance emitter, and all combat/taunt animations.
 *   - Combat line bank completeness and non-repeating picker.
 *   - Stationary heavy attacks with telegraphed windups (`vulcan_windup`, `howitzer_aim`, `eyebeam_charge`,
 *     `palm_charge`) — zero horizontal movement during windup/fire and mutually exclusive cadence.
 *   - Mobile basic uncharged crimson palm energy ball (fires while running, forward-cone ONLY).
 *   - Distance-based running melee sweep, vehicle flipping, and high-velocity super meatbowling
 *     (`e.airborne = true`, launch speed >= 60 m/s, synced bowling arc).
 *   - Two-way enemy AI targeting: registers BOTH `FriendlyGroundTarget` (enemy vehicles) AND
 *     `ctx.allies.extraFoeProvider` (enemy Outpost infantry bullets & RPG rockets hit TIAMAT).
 *   - Expressive animated taunts (`taunt_chestbeat`, `taunt_beckon`, `taunt_flex`) with melee interrupt.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo } from '../../core/contracts';
import type { Foe, Soldier } from '../../enemies/outpost/soldier';
import type { Enemy } from '../../enemies/Enemy';
import { Juggernaut } from '../../enemies/bosses';
import { profileOf } from '../../enemies/reactions';
import { activeRedBeamCount } from '../../fx/recipes/redBeam';
import { ModelMaterials } from '../../progression/modelkit';
import { AIM, angleBetween, TIMING, wrapPi } from './anim';
import {
  CAR_THROW_ARC_OPTS,
  JET_SWAT_OPTS,
  solveJetSwatLeap,
  solveLeadIntercept,
  solveThrownVehicleArc,
  type JetSwatSolution,
} from './ballistics';
import {
  isStationaryTiamatAction,
  TiamatAlly,
  TIAMAT_STATS,
  type LiveRocketLike,
  type TiamatAction,
  type TiamatJetTarget,
} from './controller';
import { TIAMAT_COMBAT_LINES, TiamatLinePicker, type TiamatLineKind, type TiamatSubject } from './lines';
import { TiamatModel, type TiamatClawAction, type TiamatPoseInput } from './model';
import { DEFAULT_TIAMAT_RAGE_CONFIG, TiamatRageState } from './rage';
import { buildTiamatShield, isIncomingBlockedByShield, updateTiamatShield } from './shield';
import { tiamatSubjectOfVehicleKind } from './subjects';
import { subjectForEnemyId, subjectForVehicleKind, TiamatThreatTracker } from './threat';

function makeMaterials(scene: THREE.Scene): ModelMaterials {
  const ctx = {
    render: {
      scene,
      materials: { patch: <T>(m: T): T => m },
    },
  } as unknown as Ctx;
  return new ModelMaterials(ctx);
}

interface FakeEnemy {
  uid: number;
  id: string;
  alive: boolean;
  health: number;
  isBoss: boolean;
  dyingKind: 'none' | 'crash' | 'boss';
  pinned: boolean;
  carried: boolean;
  airborne: boolean;
  verticalSpeed: number;
  yaw: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  push: THREE.Vector3;
  def: { id: string; boss?: unknown };
  char: { root: THREE.Group };
  maxHealth?: number;
  armor?: number;
  downed?: boolean;
  entrance?: string;
}

function makeEnemy(uid: number, x: number, z: number, opts?: Partial<FakeEnemy>): FakeEnemy {
  const pos = new THREE.Vector3(x, 0, z);
  const root = new THREE.Group();
  root.position.copy(pos);
  const id = opts?.id ?? opts?.def?.id ?? 'trooper';
  return {
    uid,
    id,
    alive: true,
    health: 120,
    maxHealth: 120,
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
    def: { id },
    char: { root },
    ...opts,
  };
}

function makeTiamatHarness() {
  const scene = new THREE.Scene();
  const materials = makeMaterials(scene);
  const alive: FakeEnemy[] = [];
  const appliedDamage: { enemy: FakeEnemy; info: DamageInfo; airborneAtHit: boolean; velAtHit: THREE.Vector3; verticalAtHit: number }[] = [];
  const blasts: { at: THREE.Vector3; source: string; selfDamage: number; kind?: string }[] = [];
  const explosions: { at: THREE.Vector3; kind?: string; radius?: number }[] = [];
  const markers: { label: string; color?: string }[] = [];
  const sounds: string[] = [];
  const tracers: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[] = [];
  const tossedWrecks: THREE.Vector3[] = [];
  const discardedWrecks: unknown[] = [];
  const extras: TiamatJetTarget[] = [];
  const liveVehicles: Array<{
    uid: number;
    alive: boolean;
    retired: boolean;
    position: THREE.Vector3;
    center?: THREE.Vector3;
    def: { kind: string; halfLength: number };
    nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => void;
    take: (dmg: number, part: unknown, source: string, at: THREE.Vector3) => void;
    seizeForThrow?: (source: string) => unknown;
  }> = [];
  const wrecks: Array<{
    root: THREE.Group;
    halfWidth?: number;
    halfLength: number;
    carried?: boolean;
    keep?: boolean;
    airborne?: boolean;
    toss: (vel: THREE.Vector3) => void;
    setCarried?: (held: boolean) => void;
    setCarriedPose?: (pos: THREE.Vector3, quat: THREE.Quaternion) => void;
    launch?: (vel: THREE.Vector3) => void;
  }> = [];
  const registeredTargets = new Set<unknown>();
  const outpostSoldiers: Array<{ e: { id: string; position: THREE.Vector3 }; foe: Foe | null }> = [];
  const liveRockets: LiveRocketLike[] = [];
  const spawnedProjectiles: Array<{
    origin: THREE.Vector3;
    velocity: THREE.Vector3;
    kind: string;
    team: string;
    source: string;
    damage: number;
  }> = [];
  const corpses: THREE.Vector3[] = [];
  const punts: Array<{ origin: THREE.Vector3; dir: THREE.Vector3 }> = [];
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
    interceptRocket: ((p: LiveRocketLike) => boolean) | null;
  } = {
    extraFoeProvider: null,
    shootableProvider: null,
    blastReceiver: null,
    interceptRocket: null,
  };

  const time = { elapsed: 0, dt: 1 / 60, playerDt: 1 / 60 };
  const commsLines: Array<{ kind: string; speaker?: string; text: string; ally?: boolean }> = [];

  const ctx = {
    time,
    allies: alliesHost,
    events: {
      emit: vi.fn((event: string, payload: unknown) => {
        if (event === 'comms:line') {
          commsLines.push(payload as { kind: string; speaker?: string; text: string; ally?: boolean });
        }
      }),
    },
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
      position: new THREE.Vector3(0, 0, -10),
      eye: new THREE.Vector3(0, 1.7, -10),
      velocity: new THREE.Vector3(),
    },
    camera: {
      addTrauma: vi.fn(),
    },
    world: {
      nav: {
        groundHeight: () => 0,
      },
    },
    physics: {
      raycastInto: () => false,
    },
    hud: {
      follow: vi.fn((_pos: THREE.Vector3, label: string, color?: string) => {
        markers.push({ label, color });
        return vi.fn();
      }),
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
    gore: {
      nearestCorpse: (origin: THREE.Vector3, maxDist: number, out: THREE.Vector3) => {
        let bestD2 = maxDist * maxDist;
        let found = false;
        for (const c of corpses) {
          const d2 = c.distanceToSquared(origin);
          if (d2 < bestD2) {
            bestD2 = d2;
            out.copy(c);
            found = true;
          }
        }
        return found;
      },
      punt: vi.fn((origin: THREE.Vector3, dir: THREE.Vector3) => {
        punts.push({ origin: origin.clone(), dir: dir.clone() });
        return corpses.length > 0 ? 1 : 0;
      }),
    },
    combat: {
      explode: vi.fn((at: THREE.Vector3, spec: { source: string; selfDamage?: number; kind?: string }) => {
        blasts.push({ at: at.clone(), source: spec.source, selfDamage: spec.selfDamage ?? 1, kind: spec.kind });
      }),
      projectiles: {
        active: liveRockets,
        consumeProjectile: (p: LiveRocketLike) => {
          const idx = liveRockets.indexOf(p);
          if (idx >= 0) {
            liveRockets.splice(idx, 1);
            p.live = false;
            return true;
          }
          return false;
        },
      },
      spawnProjectile: vi.fn((spec: {
        origin: THREE.Vector3;
        velocity: THREE.Vector3;
        kind: string;
        team: string;
        source: string;
        damage: number;
      }) => {
        spawnedProjectiles.push({
          origin: spec.origin.clone(),
          velocity: spec.velocity.clone(),
          kind: spec.kind,
          team: spec.team,
          source: spec.source,
          damage: spec.damage,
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
          const to = new THREE.Vector3(e.position.x, e.position.y + 1, e.position.z).sub(origin);
          const proj = to.dot(dir);
          if (proj <= 0 || proj > maxDist) continue;
          const closest = origin.clone().addScaledVector(dir, proj);
          if (closest.distanceTo(new THREE.Vector3(e.position.x, e.position.y + 1, e.position.z)) < 1.2) {
            if (!best || proj < best.distance) best = { enemy: e, distance: proj, point: closest };
          }
        }
        return best;
      },
      applyDamage: (e: FakeEnemy, info: DamageInfo) => {
        appliedDamage.push({
          enemy: e,
          info: { ...info, point: info.point.clone(), dir: info.dir.clone() },
          airborneAtHit: e.airborne,
          velAtHit: e.velocity.clone(),
          verticalAtHit: e.verticalSpeed,
        });
        e.health -= info.amount;
        const killed = e.health <= 0;
        if (killed) e.alive = false;
        return { applied: info.amount, killed };
      },
      afflict: vi.fn(),
      vehicles: {
        live: liveVehicles,
        wrecks,
        extras,
        discardWreck: (w: unknown) => {
          const idx = wrecks.indexOf(w as (typeof wrecks)[number]);
          if (idx >= 0) wrecks.splice(idx, 1);
          discardedWrecks.push(w);
        },
        registerFriendlyTarget: (t: unknown) => registeredTargets.add(t),
        unregisterFriendlyTarget: (t: unknown) => registeredTargets.delete(t),
        cancelFriendlyBlastNear: vi.fn(() => false),
      },
    },
  } as unknown as Ctx;

  return {
    ctx,
    scene,
    materials,
    alive,
    appliedDamage,
    blasts,
    explosions,
    markers,
    sounds,
    tracers,
    liveVehicles,
    wrecks,
    extras,
    tossedWrecks,
    discardedWrecks,
    registeredTargets,
    alliesHost,
    outpostSoldiers,
    commsLines,
    liveRockets,
    spawnedProjectiles,
    corpses,
    punts,
    step: (tiamat: TiamatAlly, seconds: number, dt = 0.04) => {
      const steps = Math.ceil(seconds / dt);
      for (let i = 0; i < steps; i++) {
        time.elapsed += dt;
        tiamat.update(dt);
      }
    },
  };
}

describe('TIAMAT Bespoke Model & Voice Lines', () => {
  it('builds a bespoke horned ogre-robot rig with twin eyes, howitzer, vulcan, siege claw, palm emitter, and all combat/taunt animations', () => {
    const scene = new THREE.Scene();
    const model = new TiamatModel(makeMaterials(scene));
    scene.add(model.root);

    const actions: TiamatClawAction[] = [
      'idle', 'windup', 'sweep', 'grab_hold', 'throw_release', 'roar',
      'vulcan_windup', 'vulcan_fire', 'howitzer_aim', 'howitzer_fire',
      'howitzer_barrage_windup', 'howitzer_barrage_fire',
      'leap_windup', 'leap_air', 'leap_slam',
      'jugg_rip_lift', 'jugg_rip_tear',
      'palm_charge', 'palm_blast_release', 'taunt_chestbeat', 'taunt_beckon', 'taunt_flex',
    ];
    for (const clawAction of actions) {
      const pose: TiamatPoseInput = {
        speed: clawAction === 'idle' ? 8.5 : 0,
        charging: clawAction === 'idle',
        headYaw: 0,
        headPitch: 0,
        jawOpen: 0.7,
        eyeRage: clawAction === 'roar' ? 1 : 0.3,
        howitzerYaw: 0,
        howitzerPitch: 0.1,
        howitzerDeploy: (clawAction === 'howitzer_aim' || clawAction === 'howitzer_fire') ? 1 : 0,
        vulcanPitch: 0,
        vulcanYaw: 0,
        vulcanSpinRate: clawAction === 'vulcan_fire' ? 1 : 0,
        clawAction,
        clawPhase: 0.5,
        clawGrip: clawAction === 'grab_hold' ? 1 : 0.2,
        hitFlash: 0,
        palmShotPhase: clawAction === 'idle' ? 0.35 : 0,
        palmChargeLevel: clawAction === 'palm_charge' ? 0.8 : 0,
        grounded: clawAction !== 'leap_air',
        damageFlinch: clawAction === 'idle' ? 0.3 : 0,
        exhaustBoost: clawAction === 'leap_air' ? 1 : 0,
      };
      model.update(0.05, pose);
    }

    // 1. Stowed howitzer (howitzerDeploy = 0) + raised grab_hold claw:
    //    howitzer folds upright along his back pointing skyward while left siege claw is raised high
    for (let i = 0; i < 15; i++) {
      model.update(0.1, {
        speed: 8.5, charging: true, headYaw: 0, headPitch: 0, jawOpen: 0.9, eyeRage: 1,
        howitzerYaw: 0, howitzerPitch: 0.1, howitzerDeploy: 0,
        vulcanPitch: 0, vulcanYaw: 0, vulcanSpinRate: 1,
        clawAction: 'grab_hold', clawPhase: 0.5, clawGrip: 1, hitFlash: 0,
      });
    }
    const stowedBore = model.howitzerBore(new THREE.Vector3());
    expect(stowedBore.y).toBeGreaterThan(0.65);
    const clawGrip = model.clawGripWorld(new THREE.Vector3());
    const leftPalm = model.leftPalmWorld(new THREE.Vector3());
    expect(clawGrip.x).toBeGreaterThan(0.5);
    expect(clawGrip.y).toBeGreaterThan(1.8);
    expect(leftPalm.x).toBeGreaterThan(0.5);
    expect(leftPalm.y).toBeGreaterThan(1.6);

    // 2. Deployed howitzer (howitzerDeploy = 1): folds forward over his left shoulder pointing at target
    for (let i = 0; i < 15; i++) {
      model.update(0.1, {
        speed: 0, charging: false, headYaw: 0, headPitch: 0, jawOpen: 0.4, eyeRage: 0.6,
        howitzerYaw: 0, howitzerPitch: 0.05, howitzerDeploy: 1,
        vulcanPitch: 0, vulcanYaw: 0, vulcanSpinRate: 0,
        clawAction: 'howitzer_aim', clawPhase: 0.9, clawGrip: 0.7, hitFlash: 0,
      });
    }
    const eyeL = model.leftEyeWorld(new THREE.Vector3());
    const eyeR = model.rightEyeWorld(new THREE.Vector3());
    const howitzerMuzzle = model.howitzerMuzzle(new THREE.Vector3());
    const howitzerBore = model.howitzerBore(new THREE.Vector3());
    const vulcanMuzzle = model.vulcanMuzzle(new THREE.Vector3());
    const vulcanBore = model.vulcanBore(new THREE.Vector3());

    expect(eyeL.y).toBeGreaterThan(2.9);
    expect(eyeR.y).toBeGreaterThan(2.9);
    expect(eyeL.distanceTo(eyeR)).toBeGreaterThan(0.1);
    expect(eyeL.distanceTo(eyeR)).toBeLessThan(0.24);

    expect(howitzerMuzzle.y).toBeGreaterThan(2.8);
    expect(howitzerBore.z).toBeGreaterThan(0.75);
    expect(vulcanMuzzle.x).toBeLessThan(-0.5);
    expect(vulcanBore.z).toBeGreaterThan(0.7);
    model.dispose();
  });

  it('defines combat lines across every category with unique IDs and non-repeating selection', () => {
    const ids = TIAMAT_COMBAT_LINES.map(l => l.id);
    expect(new Set(ids).size).toBe(TIAMAT_COMBAT_LINES.length);
    const kinds: TiamatLineKind[] = ['deploy', 'death', 'eyebeam', 'throw', 'melee', 'vehicle', 'howitzer', 'minigun', 'kill'];
    const picker = new TiamatLinePicker();
    for (const kind of kinds) {
      const a = picker.pick(kind);
      const b = picker.pick(kind);
      expect(a.kind).toBe(kind);
      expect(b.kind).toBe(kind);
      expect(a.id).not.toBe(b.id);
    }
  });
});

describe('TIAMAT Paced Combat, Stationary Windups, Red Palm Shots, Super Meatbowling & Enemy AI Targeting', () => {
  it('registers as BOTH a vehicle FriendlyGroundTarget AND an Outpost infantry Foe so enemy infantry shoot & damage him', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);

    tiamat.deploy(new THREE.Vector3(0, 0, 20), 0);
    expect(h.registeredTargets.size).toBe(1);
    expect(h.alliesHost.extraFoeProvider).not.toBeNull();

    // Enemy Outpost rifleman 30 m away queries extraFoeProvider -> targets TIAMAT!
    const rifleman = { e: { id: 'trooper', position: new THREE.Vector3(0, 0, 50) }, foe: null as Foe | null };
    h.outpostSoldiers.push(rifleman);
    const foe = h.alliesHost.extraFoeProvider!(rifleman as unknown as Soldier);
    expect(foe).not.toBeNull();
    expect(foe!.alive).toBe(true);
    rifleman.foe = foe;

    // Enemy shoots TIAMAT low/off-weakspot -> tracer emitted, bullet bounces off armor for 0 dmg (ricochet, no armour_crunch)!
    const hpBefore = tiamat.health;
    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0.05); // deflects off lower non-glow armor
    foe!.shotAt(new THREE.Vector3(0, 1.0, 50), 100, 0.5, 'trooper');
    randSpy.mockRestore();
    expect(tiamat.health).toBe(hpBefore);
    expect(h.tracers.some(t => t.kind === 'enemy')).toBe(true);
    expect(h.sounds).toContain('ricochet');
    expect(h.sounds).not.toContain('armour_crunch');

    // Enemy rocketeer launches RPG blast at TIAMAT -> delayed explosive damage ALWAYS lands with veh_hit_heavy!
    const hpBeforeRocket = tiamat.health;
    foe!.blast(new THREE.Vector3(0, 1.0, 20), 5, 120, 0.25, 'rocketeer');
    h.step(tiamat, 0.35, 0.05);
    expect(tiamat.health).toBeLessThan(hpBeforeRocket);
    expect(h.sounds).toContain('veh_hit_heavy');
    expect(h.sounds).not.toContain('armour_crunch');

    // Dismissing cleanly unhooks extraFoeProvider and clears soldier.foe!
    tiamat.dismiss();
    expect(h.registeredTargets.size).toBe(0);
    expect(h.alliesHost.extraFoeProvider).toBeNull();
    expect(rifleman.foe).toBeNull();
    tiamat.dispose();
  });

  it('fires basic uncharged crimson palm energy balls WHILE MOVING only at enemies in his forward cone', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0); // Facing +Z

    // Put an enemy BEHIND TIAMAT (at -Z) and verify he does NOT immediately fire a palm shot backward on frame 1
    const behind = makeEnemy(1, 0, -28, { health: 2000 });
    h.alive.push(behind);
    // Keep heavy recovery up while checking first 0.85 s
    h.ctx.time.elapsed += 0.04;
    tiamat.update(0.04);
    expect(h.blasts.some(b => b.source === 'ally_tiamat_palm')).toBe(false);

    // Now place an enemy directly IN FRONT (+Z, 38 m) so TIAMAT runs forward and fires uncharged red palm balls on the move!
    h.alive.length = 0;
    const front = makeEnemy(2, 0, 38, { health: 3000 });
    h.alive.push(front);
    tiamat.yaw = 0;

    let firedWhileMoving = false;
    const startZ = tiamat.position.z;
    for (let i = 0; i < 45; i++) {
      const prevRailCount = h.sounds.filter(s => s === 'railgun_fire').length;
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);
      const nextRailCount = h.sounds.filter(s => s === 'railgun_fire').length;
      if (nextRailCount > prevRailCount && tiamat.velocity.length() > 4) {
        firedWhileMoving = true;
      }
    }

    expect(tiamat.position.z - startZ).toBeGreaterThan(6);
    expect(firedWhileMoving).toBe(true);
    // Wait for palm orb to impact target
    h.step(tiamat, 0.8, 0.04);
    const palmBlasts = h.blasts.filter(b => b.source === 'ally_tiamat_palm');
    expect(palmBlasts.length).toBeGreaterThanOrEqual(1);
    expect(palmBlasts[0]!.selfDamage).toBe(0);
    tiamat.dispose();
  });

  it('locks TIAMAT stationary during heavy windups and attacks (minigun, 105mm howitzer, eye-beams, charged palm blast) and rotates through all four', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Place durable enemies at 75 m so TIAMAT cycles through his stationary heavy arsenal with windups!
    const targetA = makeEnemy(31, 0, 75, { health: 50000 });
    const targetB = makeEnemy(32, 3, 77, { health: 50000 });
    h.alive.push(targetA, targetB);

    const seenActions = new Set<TiamatAction>();
    let movedWhileStationary = false;
    let sawTwinBeams = false;

    for (let i = 0; i < 650; i++) {
      // Keep enemies at 65 m so TIAMAT stays in ranged heavy-weapon band across the full rotation test
      targetA.position.set(0, 0, tiamat.position.z + 65);
      targetB.position.set(3, 0, tiamat.position.z + 67);

      const prevX = tiamat.position.x;
      const prevZ = tiamat.position.z;
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);

      const act = tiamat.status.action;
      seenActions.add(act);

      if (isStationaryTiamatAction(act)) {
        const moved = Math.hypot(tiamat.position.x - prevX, tiamat.position.z - prevZ);
        if (moved > 0.01 || tiamat.velocity.length() > 0.01) {
          movedWhileStationary = true;
        }
      }
      if (act === 'eyebeam_fire' && activeRedBeamCount(h.ctx) >= 2) {
        sawTwinBeams = true;
      }
    }

    expect(movedWhileStationary).toBe(false);
    // Every heavy attack must go through its telegraphed windup before firing!
    expect(seenActions.has('vulcan_windup')).toBe(true);
    expect(seenActions.has('vulcan_fire')).toBe(true);
    expect(seenActions.has('howitzer_aim')).toBe(true);
    expect(seenActions.has('howitzer_fire')).toBe(true);
    expect(seenActions.has('palm_charge')).toBe(true);
    expect(seenActions.has('palm_blast_release')).toBe(true);
    expect(seenActions.has('eyebeam_charge')).toBe(true);
    expect(seenActions.has('eyebeam_fire')).toBe(true);
    expect(sawTwinBeams).toBe(true);

    expect(h.sounds).toContain('tiamat_bootup');
    expect(h.sounds).toContain('tiamat_footstep');
    expect(h.sounds).toContain('howitzer_shot');
    expect(h.sounds).toContain('minigun_fire_loop');
    expect(h.sounds).toContain('lance_thunder');
    expect(h.sounds).toContain('lance_giant_loop');
    expect(h.sounds).not.toContain('stomp_impact');

    for (const b of h.blasts) {
      expect(b.selfDamage).toBe(0);
    }

    tiamat.dispose();
  });

  it('grabs a nearby humanoid while running and SUPER-MEATBOWLS them at 64+ m/s with real airborne ragdoll velocity', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Wait out initial grab cooldown (1.4 s)
    h.step(tiamat, 1.5, 0.04);
    const victim = makeEnemy(10, 0, 3.2);
    const farSquad1 = makeEnemy(11, 0, 52);
    const farSquad2 = makeEnemy(12, 1.5, 53);
    h.alive.push(victim, farSquad1, farSquad2);

    // Snatch victim and verify TIAMAT can STILL move while holding/chasing!
    h.step(tiamat, 0.16, 0.04);
    expect(tiamat.status.action).toBe('grab_hold');
    expect(tiamat.status.stationary).toBe(false);
    expect(victim.pinned).toBe(true);
    expect(victim.carried).toBe(true);
    expect(victim.position.y).toBeGreaterThan(0.5);
    expect(h.sounds).toContain('tiamat_grab');

    // Step through throw release -> victim unpinned & hurled at blistering 64+ m/s with airborne=true!
    h.step(tiamat, 0.7, 0.04);
    expect(victim.pinned).toBe(false);
    expect(victim.carried).toBe(false);
    expect(h.sounds).toContain('tiamat_throw');
    expect(h.sounds).not.toContain('stomp_impact');
    const throwHit = h.appliedDamage.find(d => d.enemy === victim && d.info.source === 'ally_tiamat_throw');
    expect(throwHit).toBeDefined();
    expect(throwHit!.airborneAtHit).toBe(true);
    expect(Math.hypot(throwHit!.velAtHit.x, throwHit!.velAtHit.z)).toBeGreaterThanOrEqual(62);
    expect(throwHit!.verticalAtHit).toBeGreaterThanOrEqual(10);
    expect(throwHit!.info.severMult).toBe(0);

    tiamat.dispose();
  });

  it('ragdolls entire crowds into the air and flips live enemy vehicles while running on horizontal minigun melee sweep', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    h.step(tiamat, 1.2, 0.04);

    const humveePos = new THREE.Vector3(0, 0, 4.5);
    const humvee = {
      uid: 99,
      alive: true,
      retired: false,
      position: humveePos,
      def: { kind: 'humvee', halfLength: 2.4 },
      nearest: (_at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => {
        out.part = { def: { name: 'hull' } };
        out.distance = _at.distanceTo(humveePos);
        out.point.copy(humveePos);
      },
      take: (dmg: number) => {
        if (dmg >= 600 && humvee.alive) {
          humvee.alive = false;
          const wreckRoot = new THREE.Group();
          wreckRoot.position.copy(humveePos);
          h.wrecks.push({
            root: wreckRoot,
            halfLength: 2.4,
            toss: (vel: THREE.Vector3) => { h.tossedWrecks.push(vel.clone()); },
          });
        }
      },
    };
    h.liveVehicles.push(humvee);

    const squad = [
      makeEnemy(21, -2.5, 4.0),
      makeEnemy(22, 2.5, 4.2),
      makeEnemy(23, -1.0, 5.5),
      makeEnemy(24, 1.2, 5.8),
    ];
    h.alive.push(...squad);

    h.step(tiamat, 0.6, 0.04);

    const meleeHits = h.appliedDamage.filter(d => d.info.source === 'ally_tiamat_melee');
    expect(meleeHits.length).toBeGreaterThanOrEqual(4);
    expect(meleeHits[0]!.airborneAtHit).toBe(true);
    expect(meleeHits[0]!.verticalAtHit).toBeGreaterThan(10);
    expect(h.sounds).toContain('tiamat_melee');
    expect(h.sounds).not.toContain('stomp_impact');

    expect(humvee.alive).toBe(false);
    expect(h.tossedWrecks.length).toBeGreaterThanOrEqual(1);
    expect(h.tossedWrecks[0]!.y).toBeGreaterThan(10);

    tiamat.dispose();
  });

  it('waits for animations to finish before starting another (zero mid-anim cancelling)', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    tiamat.triggerTaunt('taunt_chestbeat');
    expect(tiamat.status.action).toBe('taunt_chestbeat');
    expect(tiamat.status.stationary).toBe(true);

    // Attempting to trigger a second taunt mid-animation is ignored until the current one finishes!
    tiamat.triggerTaunt('taunt_flex');
    expect(tiamat.status.action).toBe('taunt_chestbeat');

    h.step(tiamat, 0.5, 0.04);
    expect(h.sounds).toContain('metal_clang');
    expect(h.sounds).not.toContain('armour_crunch');

    // Even if enemies rush in mid-taunt, TIAMAT finishes his taunt animation cleanly before starting melee!
    h.alive.push(makeEnemy(50, 0, 4.0), makeEnemy(51, 1.5, 4.2));
    h.step(tiamat, 0.2, 0.04);
    expect(tiamat.status.action).toBe('taunt_chestbeat');

    // Once the full chestbeat duration completes, he transitions cleanly into combat
    h.step(tiamat, TIAMAT_STATS.tauntChestbeatDuration, 0.04);
    expect(tiamat.status.action).not.toBe('taunt_chestbeat');

    tiamat.dispose();
  });

  it('routes combat barks to proximity-gated bottom-left chat (comms:line) while reserving the dialogue box for deploy & death', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);

    // Deploy uses global dialogue box ONLY — does NOT emit bottom-left comms:line
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    expect(h.commsLines.length).toBe(0);

    // Wait out deploy cooldown; place player FAR (> TIAMAT_CHAT_EARSHOT = 150 m) away -> combat bark stays silent!
    h.ctx.player.position.set(0, 0, -260);
    h.step(tiamat, 5.0, 0.04);
    tiamat.triggerTaunt('taunt_flex', true);
    expect(h.commsLines.length).toBe(0);

    // Move player within proximity (< 65 m) -> combat bark emits to bottom-left comms chat!
    h.ctx.player.position.set(0, 0, -18);
    h.step(tiamat, TIAMAT_STATS.tauntFlexDuration + 0.2, 0.04);
    tiamat.triggerTaunt('taunt_beckon', true);
    expect(h.commsLines.length).toBe(1);
    expect(h.commsLines[0]!.speaker).toBe('TIAMAT');
    expect(h.commsLines[0]!.ally).toBe(true);

    // Defeat uses global dialogue box ONLY — does NOT add a bottom-left comms:line
    const beforeDeathCount = h.commsLines.length;
    tiamat.takeDamage(99999);
    expect(tiamat.alive).toBe(false);
    expect(h.commsLines.length).toBe(beforeDeathCount);

    tiamat.dispose();
  });

  it('grabs a Juggernaut, lifts it overhead, and rips it in half with ally_tiamat_rip (no boss_death, no stomp_impact)', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    const jugg = makeEnemy(90, 0, 4.2, {
      health: 2400,
      maxHealth: 2400,
      armor: 1200,
      isBoss: true,
      def: { id: 'juggernaut', boss: true },
      downed: false,
      entrance: 'none',
    });
    h.alive.push(jugg);

    // First frame enters jugg_rip_lift and hoists the Juggernaut overhead!
    h.step(tiamat, 0.08, 0.04);
    expect(tiamat.status.action).toBe('jugg_rip_lift');
    expect(tiamat.status.stationary).toBe(true);
    expect(jugg.pinned).toBe(true);
    expect(jugg.carried).toBe(true);

    // Advance near end of lift -> Juggernaut is hoisted high overhead and tilted horizontal
    h.step(tiamat, TIAMAT_STATS.juggRipLiftDuration - 0.12, 0.04);
    expect(jugg.position.y).toBeGreaterThan(3.0);
    expect(Math.abs(jugg.char.root.rotation.z)).toBeGreaterThan(1.0);

    // Complete lift + tear -> executes lethal ally_tiamat_rip across abdomen
    h.step(tiamat, TIAMAT_STATS.juggRipTearDuration + 0.2, 0.04);
    const ripHit = h.appliedDamage.find(d => d.info.source === 'ally_tiamat_rip');
    expect(ripHit).toBeDefined();
    expect(ripHit!.info.region).toBe('abdomen');
    expect(ripHit!.info.pierces).toBe(true);
    expect(ripHit!.info.armorPiercing).toBe(true);
    expect(jugg.alive).toBe(false);
    expect(h.sounds).toContain('tiamat_grab');
    expect(h.sounds).toContain('tiamat_melee');
    expect(h.sounds).toContain('tiamat_throw');
    expect(h.sounds).not.toContain('boss_death');
    expect(h.sounds).not.toContain('stomp_impact');

    tiamat.dispose();
  });

  it('suppresses Juggernaut boss_death sound & slowmo for TIAMAT kills while keeping player kills intact and keeping Juggernaut ragdoll-immune to non-TIAMAT sources', () => {
    const fakeJugg = {
      id: 'juggernaut',
      isBoss: true,
      maxHealth: 2400,
      armor: 1200,
      position: new THREE.Vector3(0, 0, 0),
      center: new THREE.Vector3(0, 1.8, 0),
      def: { id: 'juggernaut', machine: false, boss: {} },
      char: { anim: { play: vi.fn() } },
    } as unknown as Enemy;

    // 1. Player & all non-TIAMAT sources still see profileOf(juggernaut) === null (cannot ragdoll Juggernauts)
    expect(profileOf(fakeJugg)).toBeNull();

    // 2. Juggernaut.filter caps player damage to maxHit, but allows TIAMAT rip takedown uncapped
    const boss = new Juggernaut(fakeJugg);
    const played: string[] = [];
    const pushed: string[] = [];
    const popped: string[] = [];
    let hitStops = 0;
    const world = {
      now: 10,
      ctx: {
        audio: { play: (id: string) => { played.push(id); } },
        time: {
          hitStop: () => { hitStops++; },
          pushScale: (id: string) => { pushed.push(id); },
          popScale: (id: string) => { popped.push(id); },
        },
        render: { post: { flash: vi.fn() } },
        camera: { addTrauma: vi.fn() },
        player: { position: new THREE.Vector3(0, 0, 10) },
        combat: { explode: vi.fn() },
        gore: { gib: vi.fn() },
      },
    } as never;

    const playerHit: DamageInfo = {
      amount: 9999,
      type: 'bullet',
      point: new THREE.Vector3(),
      dir: new THREE.Vector3(0, 0, 1),
      force: 50,
      source: 'rifle',
    };
    const ripHit: DamageInfo = {
      amount: 9999,
      type: 'melee',
      point: new THREE.Vector3(),
      dir: new THREE.Vector3(1, 0, 0),
      force: 360,
      source: 'ally_tiamat_rip',
    };
    expect(boss.filter(fakeJugg, world, 9999, playerHit)).toBeLessThan(500);
    expect(boss.filter(fakeJugg, world, 9999, ripHit)).toBe(9999);

    // 3. TIAMAT kill triggers ZERO boss_death audio, ZERO hitStop, ZERO bossDeath slowmo
    boss.onDeath(fakeJugg, world, { ...playerHit, source: 'ally_tiamat_eyebeam' });
    boss.finish(fakeJugg, world);
    expect(played).not.toContain('boss_death');
    expect(pushed).not.toContain('bossDeath');
    expect(popped).not.toContain('bossDeath');
    expect(hitStops).toBe(0);

    // 4. Player kill STILL triggers boss_death audio, hitStop, and bossDeath slowmo as normal
    const boss2 = new Juggernaut(fakeJugg);
    boss2.onDeath(fakeJugg, world, playerHit);
    boss2.finish(fakeJugg, world);
    expect(played).toContain('boss_death');
    expect(pushed).toContain('bossDeath');
    expect(popped).toContain('bossDeath');
    expect(hitStops).toBe(1);
  });

  it('fires 3 uncharged weak pulse balls in rapid sequence every time and explodes BOTH weak & charged palm orbs in RED (never blue plasmaBurst)', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Durable enemy 42 m ahead in front of TIAMAT
    const target = makeEnemy(101, 0, 42, { health: 25000 });
    h.alive.push(target);

    // Step through initial cooldown (0.7 s) + 3-shot burst (2 * 0.19 s = 0.38 s)
    h.step(tiamat, 1.35, 0.04);
    const railShots = h.sounds.filter(s => s === 'railgun_fire').length;
    expect(railShots).toBeGreaterThanOrEqual(3);

    // Wait for all 3 weak pulse orbs to arrive & detonate
    h.step(tiamat, 1.1, 0.04);
    const weakPalmBlasts = h.blasts.filter(b => b.source === 'ally_tiamat_palm');
    expect(weakPalmBlasts.length).toBeGreaterThanOrEqual(3);
    for (const b of weakPalmBlasts) {
      expect(b.kind).toBe('enemy');
      expect(b.selfDamage).toBe(0);
    }

    // Also run until at least one charged palm blast detonates and confirm ZERO blue plasmaBurst explosions anywhere!
    for (let i = 0; i < 450; i++) {
      target.position.set(0, 0, tiamat.position.z + 58);
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);
      if (h.blasts.some(b => b.source === 'ally_tiamat_palm_charged')) break;
    }
    const chargedPalmBlasts = h.blasts.filter(b => b.source === 'ally_tiamat_palm_charged');
    expect(chargedPalmBlasts.length).toBeGreaterThanOrEqual(1);
    for (const b of chargedPalmBlasts) {
      expect(b.kind).toBe('enemy');
      expect(b.selfDamage).toBe(0);
    }
    expect(h.explosions.filter(e => e.kind === 'enemy').length).toBeGreaterThanOrEqual(4);
    expect(h.explosions.some(e => e.kind === 'plasmaBurst')).toBe(false);

    tiamat.dispose();
  });

  it('fires a vertical back-folded 105mm artillery barrage dropping 3–5 shells on the targeted area while stationary', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    const dropZone = new THREE.Vector3(0, 0, 52);
    h.alive.push(
      makeEnemy(120, 0, 52, { health: 600 }),
      makeEnemy(121, 3, 54, { health: 600 }),
      makeEnemy(122, -3, 50, { health: 600 }),
    );

    const startPos = tiamat.position.clone();
    tiamat.triggerHowitzerBarrage(dropZone, true);
    expect(tiamat.status.action).toBe('howitzer_barrage_windup');
    expect(tiamat.status.stationary).toBe(true);

    let sawFire = false;
    let movedDuringBarrage = false;
    for (let i = 0; i < 120; i++) {
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);
      const act = tiamat.status.action;
      if (act === 'howitzer_barrage_fire') sawFire = true;
      if (act === 'howitzer_barrage_windup' || act === 'howitzer_barrage_fire') {
        if (tiamat.position.distanceTo(startPos) > 0.01) movedDuringBarrage = true;
      }
    }

    expect(sawFire).toBe(true);
    expect(movedDuringBarrage).toBe(false);

    // 3–5 upward launches (howitzer_shot + skyward hellfire tracers)
    const verticalShots = h.sounds.filter(s => s === 'howitzer_shot').length;
    expect(verticalShots).toBeGreaterThanOrEqual(3);
    expect(verticalShots).toBeLessThanOrEqual(5);
    const skyTracers = h.tracers.filter(t => t.kind === 'hellfire' && t.to.y > 40);
    expect(skyTracers.length).toBe(verticalShots);

    // Wait for all 3–5 falling 105mm shells to drop and detonate near dropZone!
    h.step(tiamat, 3.0, 0.04);
    const howitzerBlasts = h.blasts.filter(b => b.source === 'ally_tiamat_howitzer');
    expect(howitzerBlasts.length).toBe(verticalShots);
    for (const b of howitzerBlasts) {
      expect(b.selfDamage).toBe(0);
      expect(Math.hypot(b.at.x - dropZone.x, b.at.z - dropZone.z)).toBeLessThan(TIAMAT_STATS.howitzerBarrageSpread + 2.5);
    }

    tiamat.dispose();
  });

  it('executes a big ballistic arc leap slam soaring high overhead and crushing opponents on landing', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    const squad1 = makeEnemy(130, 0, 26, { health: 220 });
    const squad2 = makeEnemy(131, 2.2, 27, { health: 220 });
    const jugg = makeEnemy(132, -1.8, 25.5, {
      health: 2400,
      maxHealth: 2400,
      isBoss: true,
      def: { id: 'juggernaut', boss: true },
    });
    h.alive.push(squad1, squad2, jugg);

    tiamat.triggerLeapSlam(new THREE.Vector3(0, 0, 26), true);
    expect(tiamat.status.action).toBe('leap_windup');

    let peakY = 0;
    let sawAir = false;
    let sawSlam = false;
    let footstepsWhileAirborne = 0;

    for (let i = 0; i < 85; i++) {
      const stepsBefore = h.sounds.filter(s => s === 'tiamat_footstep').length;
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);
      const stepsAfter = h.sounds.filter(s => s === 'tiamat_footstep').length;

      if (tiamat.status.action === 'leap_air') {
        sawAir = true;
        peakY = Math.max(peakY, tiamat.position.y);
        if (stepsAfter > stepsBefore) footstepsWhileAirborne++;
      }
      if (tiamat.status.action === 'leap_slam') {
        sawSlam = true;
      }
    }

    expect(sawAir).toBe(true);
    expect(sawSlam).toBe(true);
    expect(peakY).toBeGreaterThan(7.5);
    expect(footstepsWhileAirborne).toBe(0);
    expect(tiamat.position.z).toBeGreaterThan(22);
    expect(tiamat.position.y).toBeCloseTo(0, 1);

    // Leap slam uses source 'ally_tiamat_melee' so Juggernauts caught in the crater ragdoll!
    const leapBlasts = h.blasts.filter(b => b.source === 'ally_tiamat_melee');
    expect(leapBlasts.length).toBeGreaterThanOrEqual(1);
    expect(leapBlasts[0]!.selfDamage).toBe(0);

    const leapHits = h.appliedDamage.filter(d => d.info.source === 'ally_tiamat_melee');
    expect(leapHits.length).toBeGreaterThanOrEqual(3);
    const infantryHit = leapHits.find(d => d.enemy === squad1);
    expect(infantryHit?.airborneAtHit).toBe(true);
    expect(leapHits.some(d => d.enemy === jugg)).toBe(true);
    expect(h.sounds).not.toContain('stomp_impact');

    tiamat.dispose();
  });

  it('routes glowing orange weakspot hits to vehicle damage SFX, bounces bullets off non-glow armor with 0 dmg, rate-limits hit SFX, and damages normally from explosives', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    // Deploy at (0, 0, 20) facing +Z (yaw = 0)
    tiamat.deploy(new THREE.Vector3(0, 0, 20), 0);

    expect(h.alliesHost.shootableProvider).not.toBeNull();
    expect(h.alliesHost.blastReceiver).not.toBeNull();

    // 1. Player shoots TIAMAT non-glow lower armor plate from behind -> bounces off with 0 damage & ricochet/armour_stopped!
    const lowOrigin = new THREE.Vector3(0, 1.0, 0);
    const dirPlusZ = new THREE.Vector3(0, 0, 1);
    const armorHit = h.alliesHost.shootableProvider!(lowOrigin, dirPlusZ, 100);
    expect(armorHit).not.toBeNull();
    expect(armorHit!.weakspot).toBe(false);
    const hpStart = tiamat.health;
    armorHit!.hit(120, armorHit!.point, dirPlusZ, 'rifle', false);
    expect(tiamat.health).toBe(hpStart);
    expect(h.sounds).toContain('ricochet');
    expect(h.sounds).toContain('armour_stopped');
    expect(h.sounds).not.toContain('armour_crunch');

    // 2. Rapid 8-shot armor burst is rate-limited (no SFX spam!)
    const ricochetBeforeBurst = h.sounds.filter(s => s === 'ricochet').length;
    for (let i = 0; i < 8; i++) {
      armorHit!.hit(40, armorHit!.point, dirPlusZ, 'smg', false);
    }
    expect(h.sounds.filter(s => s === 'ricochet').length - ricochetBeforeBurst).toBeLessThanOrEqual(1);

    // 3. Player shoots TIAMAT's glowing orange FRONT chest furnace grille -> weakspot hit, real damage, veh_hit_light/heavy!
    const chestGlow = tiamat.model.glowWeakspotWorldCenter(0, new THREE.Vector3());
    const frontOrigin = chestGlow.clone().add(new THREE.Vector3(0, 0, 14));
    const dirToChest = chestGlow.clone().sub(frontOrigin).normalize();
    const chestHit = h.alliesHost.shootableProvider!(frontOrigin, dirToChest, 100);
    expect(chestHit).not.toBeNull();
    expect(chestHit!.weakspot).toBe(true);
    const hpBeforeChest = tiamat.health;
    chestHit!.hit(60, chestHit!.point, dirToChest, 'rifle', true);
    expect(hpBeforeChest - tiamat.health).toBe(60);
    expect(h.sounds).toContain('veh_hit_light');

    h.step(tiamat, 0.25, 0.05);
    const latestMarker = h.markers[h.markers.length - 1]!;
    expect(latestMarker.label).toContain('[-60]');
    expect(latestMarker.label).toContain(`/${tiamat.maxHealth})`);

    // 4. Player shoots TIAMAT's glowing orange REAR backpack vent from behind his actual facing -> weakspot hit + heavy vehicle SFX!
    const backGlow = tiamat.model.glowWeakspotWorldCenter(1, new THREE.Vector3());
    const rearOut = new THREE.Vector3(backGlow.x - tiamat.position.x, 0, backGlow.z - tiamat.position.z).normalize();
    const rearOrigin = backGlow.clone().addScaledVector(rearOut, 14);
    const dirToBack = backGlow.clone().sub(rearOrigin).normalize();
    const backHit = h.alliesHost.shootableProvider!(rearOrigin, dirToBack, 100);
    expect(backHit).not.toBeNull();
    expect(backHit!.weakspot).toBe(true);
    const hpBeforeBack = tiamat.health;
    backHit!.hit(120, backHit!.point, dirToBack, 'sniper', true);
    expect(hpBeforeBack - tiamat.health).toBe(120);
    expect(h.sounds).toContain('veh_hit_heavy');

    // 5. Player shoots one of TIAMAT's twin glowing orange exhaust stacks -> weakspot hit!
    const stackGlow = tiamat.model.glowWeakspotWorldCenter(2, new THREE.Vector3());
    const sideOrigin = stackGlow.clone().add(new THREE.Vector3(12, 0, 0));
    const dirToStack = stackGlow.clone().sub(sideOrigin).normalize();
    const stackHit = h.alliesHost.shootableProvider!(sideOrigin, dirToStack, 100);
    expect(stackHit).not.toBeNull();
    expect(stackHit!.weakspot).toBe(true);

    // 6. Player explosion near TIAMAT damages him normally with veh_hit_heavy, while TIAMAT's own blasts do NOT self-damage!
    h.step(tiamat, 0.3, 0.05);
    const hpBeforeOwnBlast = tiamat.health;
    h.alliesHost.blastReceiver!(tiamat.position, 10, 500, 'ally_tiamat_howitzer');
    expect(tiamat.health).toBe(hpBeforeOwnBlast);

    h.alliesHost.blastReceiver!(new THREE.Vector3(0, 0, 21), 10, 300, 'rpg');
    expect(tiamat.health).toBeLessThan(hpBeforeOwnBlast);
    expect(h.sounds).not.toContain('armour_crunch');

    // 7. Dismiss cleans up both hooks cleanly
    tiamat.dismiss();
    expect(h.alliesHost.shootableProvider).toBeNull();
    expect(h.alliesHost.blastReceiver).toBeNull();
    tiamat.dispose();
  });

  it('randomly dismembers or gibs enemies fatally launched by TIAMAT melee sweeps', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Spawn 16 troopers directly in melee sweep reach (each has 100 HP < 165 melee damage -> fatal launch!)
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      h.alive.push(makeEnemy(700 + i, Math.cos(ang) * 3.5, 3.0 + Math.sin(ang) * 1.5, { health: 100, maxHealth: 100 }));
    }

    // Drive deterministic spread across [0, 1) so both gib and limb-dismember branches are exercised
    let idx = 0;
    const randSpy = vi.spyOn(Math, 'random').mockImplementation(() => ((idx++ * 0.13) % 0.99));
    h.step(tiamat, 3.2, 0.04);
    randSpy.mockRestore();

    const meleeHits = h.appliedDamage.filter(d => d.info.source === 'ally_tiamat_melee');
    expect(meleeHits.length).toBeGreaterThanOrEqual(8);
    const gibbed = meleeHits.filter(d => d.info.gib === true);
    const severed = meleeHits.filter(d => d.info.gib === false && d.info.region !== 'chest' && (d.info.severMult ?? 0) >= 5);
    expect(gibbed.length).toBeGreaterThan(0);
    expect(severed.length).toBeGreaterThan(0);

    tiamat.dispose();
  });

  it('reliably emits heavy walking footsteps while moving across terrain', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Place player 40 m ahead so TIAMAT walks/charges to catch up
    h.ctx.player.position.set(0, 0, 45);
    const initialSteps = h.sounds.filter(s => s === 'tiamat_footstep').length;
    h.step(tiamat, 2.2, 0.04);
    const afterSteps = h.sounds.filter(s => s === 'tiamat_footstep').length;
    expect(afterSteps - initialSteps).toBeGreaterThanOrEqual(3);

    tiamat.dispose();
  });
});

describe('TIAMAT aimed fire: shots leave along the barrel and along the arm', () => {
  /** What only this file may reach into: the forced start of an attack, and the orb spawner to listen on. */
  interface Inner {
    startVulcanWindup(): void;
    spawnPalmOrb(origin: THREE.Vector3, dir: THREE.Vector3, charged: boolean): void;
    palmShotCooldown: number;
    palmBurstRemaining: number;
    heavyRecovery: number;
  }
  const inner = (t: TiamatAlly): Inner => t as unknown as Inner;

  /** Records, for every cannon round, the angle from the bore to the tracer and from the bore to the target, in radians. */
  function listenToRounds(h: ReturnType<typeof makeTiamatHarness>, tiamat: TiamatAlly, target: FakeEnemy) {
    const rounds: { boreToRound: number; boreToTarget: number; at: number }[] = [];
    const bore = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    h.ctx.fx.tracer = ((from: THREE.Vector3, to: THREE.Vector3) => {
      tiamat.model.vulcanBore(bore);
      a.subVectors(to, from);
      b.set(target.position.x, target.position.y + 1.15, target.position.z).sub(from);
      rounds.push({ boreToRound: angleBetween(bore, a), boreToTarget: angleBetween(bore, b), at: h.ctx.time.elapsed });
    }) as unknown as Ctx['fx']['tracer'];
    return rounds;
  }

  it('fires every cannon round down the real bore while tracking a target that moves across and up and down', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const target = makeEnemy(71, 0, 40, { health: 1e9 });
    h.alive.push(target);
    const rounds = listenToRounds(h, tiamat, target);

    h.step(tiamat, 0.05, 1 / 60);
    inner(tiamat).startVulcanWindup();
    const yaw0 = tiamat.yaw;
    let feetTurned = 0;
    for (let i = 0; i < 190; i++) {
      const t = i / 60;
      target.position.set(11 * Math.sin(0.9 * t), 1.5 + 1.5 * Math.sin(1.6 * t), 40);
      h.ctx.time.elapsed += 1 / 60;
      tiamat.update(1 / 60);
      if (tiamat.status.action === 'vulcan_windup' || tiamat.status.action === 'vulcan_fire') {
        feetTurned = Math.max(feetTurned, Math.abs(wrapPi(tiamat.yaw - yaw0)));
      }
    }

    // The whole burst left: 9.5 rounds a second for 2.05 s, none held back.
    expect(rounds.length).toBeGreaterThanOrEqual(19);
    expect(tiamat.aimLog.vulcanFired).toBe(rounds.length);
    expect(tiamat.aimLog.vulcanHeld).toBe(0);
    for (const r of rounds) {
      // The tracer is the bore, give or take the gun's own cone (0.028 rad). It is never bent toward the target.
      expect(r.boreToRound).toBeLessThanOrEqual(0.028 + 1e-6);
      expect(r.boreToTarget).toBeLessThanOrEqual(AIM.fireGate);
    }
    const mean = rounds.reduce((s, r) => s + r.boreToTarget, 0) / rounds.length;
    expect(mean).toBeLessThan(1 * Math.PI / 180);
    // The target stayed inside the arc trunk and arm can reach, so his feet never turned.
    expect(feetTurned).toBeLessThan(1e-6);
    tiamat.dispose();
  });

  it('holds fire and turns his feet when the target jumps out of the arc, then fires again once the bore is on it', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const target = makeEnemy(72, 0, 40, { health: 1e9 });
    h.alive.push(target);
    const rounds = listenToRounds(h, tiamat, target);

    h.step(tiamat, 0.05, 1 / 60);
    inner(tiamat).startVulcanWindup();
    let jumpedAt = -1;
    for (let i = 0; i < 190; i++) {
      // After his fourth round the target is suddenly well round to his right, a good 100 degrees off.
      if (jumpedAt < 0 && rounds.length >= 4) {
        target.position.set(-38, 0, -8);
        jumpedAt = h.ctx.time.elapsed;
      }
      h.ctx.time.elapsed += 1 / 60;
      tiamat.update(1 / 60);
    }

    expect(jumpedAt).toBeGreaterThan(0);
    const after = rounds.filter(r => r.at > jumpedAt);
    // Trigger-pulls were held while the bore came round, and he turned his feet to bring it there.
    expect(tiamat.aimLog.vulcanHeld).toBeGreaterThanOrEqual(3);
    expect(Math.abs(wrapPi(tiamat.yaw))).toBeGreaterThan(0.6);
    // Then he fired again, on target. No round, before or after, left off the bore.
    expect(after.length).toBeGreaterThanOrEqual(3);
    expect(rounds.length + tiamat.aimLog.vulcanHeld).toBeLessThanOrEqual(21);
    for (const r of rounds) {
      expect(r.boreToRound).toBeLessThanOrEqual(0.028 + 1e-6);
      expect(r.boreToTarget).toBeLessThanOrEqual(AIM.fireGate);
    }
    // No round at all in the first moments after the jump: the bore was a long way off.
    expect(after[0]!.at - jumpedAt).toBeGreaterThan(0.3);
    tiamat.dispose();
  });

  it('raises the claw arm before the first palm orb, then sends each of the three out along the arm', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const target = makeEnemy(73, 6, 34, { health: 1e9 });
    h.alive.push(target);

    const orbs: { at: number; armToOrb: number; armToTarget: number }[] = [];
    const axis = new THREE.Vector3(), to = new THREE.Vector3();
    const spawn = inner(tiamat).spawnPalmOrb.bind(tiamat);
    inner(tiamat).spawnPalmOrb = (origin, dir, charged) => {
      tiamat.model.palmAxis(axis);
      to.set(target.position.x, target.position.y + 1.15, target.position.z).sub(origin);
      orbs.push({ at: h.ctx.time.elapsed, armToOrb: angleBetween(axis, dir), armToTarget: angleBetween(axis, to) });
      spawn(origin, dir, charged);
    };

    inner(tiamat).palmShotCooldown = 0;
    inner(tiamat).heavyRecovery = 9;
    let committedAt = -1;
    for (let i = 0; i < 90; i++) {
      target.position.x = 6 + 4 * Math.sin(i / 20);
      h.ctx.time.elapsed += 1 / 60;
      tiamat.update(1 / 60);
      if (committedAt < 0 && inner(tiamat).palmBurstRemaining > 0) committedAt = h.ctx.time.elapsed;
    }

    expect(committedAt).toBeGreaterThan(0);
    expect(orbs.length).toBe(TIAMAT_STATS.palmShotBurstCount);
    // The arm comes up first: the first orb waits for it. The other two follow at the burst's own interval.
    expect(orbs[0]!.at - committedAt).toBeGreaterThan(TIMING.palmRaise - 0.03);
    expect(orbs[0]!.at - committedAt).toBeLessThan(TIMING.palmRaise + 0.05);
    expect(orbs[1]!.at - orbs[0]!.at).toBeCloseTo(TIAMAT_STATS.palmShotBurstInterval, 1);
    expect(orbs[2]!.at - orbs[1]!.at).toBeCloseTo(TIAMAT_STATS.palmShotBurstInterval, 1);
    for (const o of orbs) {
      // Along the arm, inside the orb's own small cone (0.022 rad), and the arm is on the target.
      expect(o.armToOrb).toBeLessThanOrEqual(0.022 + 1e-6);
      expect(o.armToTarget).toBeLessThan(2 * Math.PI / 180);
    }
    expect(tiamat.velocity.length()).toBeGreaterThan(4);
    tiamat.dispose();
  });

  it('squares up to the throw while he winds it up, so the body leaves the way he faces with no snap', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    h.step(tiamat, 1.5, 1 / 60);
    const victim = makeEnemy(74, 0.4, 3.2);
    // The only place to throw him is 40 degrees round to the left, 45 m off.
    const squad = makeEnemy(75, 29, 34.5, { health: 1e9 });
    h.alive.push(victim, squad);
    tiamat.yaw = 0;

    let worstTurn = 0;
    let released = false;
    for (let i = 0; i < 80 && !released; i++) {
      const before = tiamat.yaw;
      h.ctx.time.elapsed += 1 / 60;
      tiamat.update(1 / 60);
      worstTurn = Math.max(worstTurn, Math.abs(wrapPi(tiamat.yaw - before)));
      released = tiamat.status.action === 'throw_release';
    }
    expect(released).toBe(true);
    expect(tiamat.aimLog.throws).toBe(1);
    // He turned to it over the wind-up, a few degrees a frame at most, not in one frame at the release.
    expect(worstTurn).toBeLessThan(0.12);
    const hit = h.appliedDamage.find(d => d.enemy === victim && d.info.source === 'ally_tiamat_throw');
    expect(hit).toBeDefined();
    const launchYaw = Math.atan2(hit!.velAtHit.x, hit!.velAtHit.z);
    expect(Math.abs(launchYaw)).toBeGreaterThan(0.5);
    expect(Math.abs(wrapPi(launchYaw - tiamat.yaw))).toBeLessThan(3 * Math.PI / 180);
    expect(Math.hypot(hit!.velAtHit.x, hit!.velAtHit.z)).toBeGreaterThanOrEqual(62);
    tiamat.dispose();
  });
});

/** Helper to create a physics-stepped mock Wreck for car-throw tests (exact GRAVITY = 19). */
function makeSimWreck(x: number, z: number, halfLength = 2.4, halfWidth = 1.1) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const vel = new THREE.Vector3();
  let carried = false;
  let airborne = false;
  const w = {
    root,
    halfWidth,
    halfLength,
    keep: false,
    get carried() { return carried; },
    set carried(v: boolean) { carried = v; },
    get airborne() { return airborne; },
    setCarried(held: boolean) {
      carried = held;
      if (held) {
        vel.set(0, 0, 0);
        airborne = false;
      }
    },
    setCarriedPose(pos: THREE.Vector3, quat: THREE.Quaternion) {
      root.position.copy(pos);
      root.quaternion.copy(quat);
    },
    launch(v: THREE.Vector3) {
      carried = false;
      airborne = true;
      vel.copy(v);
    },
    toss(v: THREE.Vector3) {
      carried = false;
      airborne = true;
      vel.copy(v);
    },
    step(dt: number) {
      if (carried || !airborne) return;
      vel.y -= 19 * dt;
      root.position.addScaledVector(vel, dt);
      if (root.position.y <= 0 && vel.y < 0) {
        root.position.y = 0;
        vel.set(0, 0, 0);
        airborne = false;
      }
    },
    vel,
  };
  return w;
}

describe('TIAMAT Threat Awareness, Siege Shield, Anti-Air Car Throws, Anti-Jet & Voice Hooks', () => {
  it('TiamatThreatTracker weights weak-spot hits heavily, decays over time, clusters directional fire, and detects revenge', () => {
    const tracker = new TiamatThreatTracker();
    const tiamatPos = new THREE.Vector3(0, 0, 0);
    const rifle = makeEnemy(1, 0, 10, { def: { id: 'trooper' } });
    const gunner = makeEnemy(2, 30, 0, { def: { id: 'brute' } });

    // Rifleman bounces 1 non-weakspot shot; minigunner lands 4 weakspot hits from +X
    tracker.recordHit({
      now: 1.0,
      tiamatPos,
      from: rifle.position,
      damage: 10,
      weakspot: false,
      enemy: rifle as unknown as Enemy,
    });
    for (let i = 0; i < 4; i++) {
      tracker.recordHit({
        now: 1.1 + i * 0.2,
        tiamatPos,
        from: gunner.position,
        damage: 20,
        weakspot: true,
        enemy: gunner as unknown as Enemy,
      });
    }

    const top = tracker.evaluateTopThreat();
    expect(top.record).not.toBeNull();
    expect(top.record!.enemy).toBe(gunner);
    expect(top.record!.subject).toBe('gunner');
    expect(top.switched).toBe(true);

    // Directional fire from +X triggers shield
    const dir = tracker.evaluateDirectionalFire(2.0);
    expect(dir.triggered).toBe(true);
    expect(dir.weakspotHits).toBe(4);
    expect(Math.abs(dir.yaw - Math.PI * 0.5)).toBeLessThan(0.15);

    // Killing the grudge target triggers revenge with subject 'gunner'
    gunner.alive = false;
    const rev = tracker.update(0.1, 2.1);
    expect(rev.revengeTriggered).toBe(true);
    expect(rev.revengeSubject).toBe('gunner');

    // Score decays over time
    tracker.update(20, 22.1);
    expect(tracker.evaluateTopThreat().record).toBeNull();
  });

  it('prioritizes a flanking minigunner shredding weak spots over a closer rifleman and barks grudge & revenge', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Harmless rifleman right in front (12 m), minigunner (brute) behind/flank at (-36, 0, -24)
    const closerTrooper = makeEnemy(101, 0, 12, { health: 500, def: { id: 'trooper' } });
    const flankingBrute = makeEnemy(102, -36, -24, { health: 900, def: { id: 'brute' } });
    h.alive.push(closerTrooper, flankingBrute);

    // Simulate brute minigunner landing weak-spot hits on TIAMAT via Outpost Foe callback
    const foe = h.alliesHost.extraFoeProvider!({ e: flankingBrute } as unknown as Soldier)!;
    for (let i = 0; i < 6; i++) {
      // Directly exercise takeDamage with from = brute position and explosive/weakspot pressure
      tiamat.takeDamage(28, flankingBrute.position, 'brute');
      h.step(tiamat, 0.08, 0.04);
    }

    // TIAMAT should lock grudge onto the flanking brute, bark 'grudge' ('gunner'), and turn toward it!
    expect(tiamat.threat.getCurrentGrudge()?.enemy).toBe(flankingBrute);
    expect(barks.some(b => b.kind === 'grudge' && b.subject === 'gunner')).toBe(true);

    // Step so TIAMAT turns toward (-36, -24) (yaw ≈ -2.16 rad)
    h.step(tiamat, 1.2, 0.04);
    const desiredYaw = Math.atan2(flankingBrute.position.x - tiamat.position.x, flankingBrute.position.z - tiamat.position.z);
    expect(Math.abs(wrapPi(tiamat.yaw - desiredYaw))).toBeLessThan(0.65);

    // Kill the brute -> TIAMAT barks 'revenge' with subject 'gunner'!
    flankingBrute.alive = false;
    h.step(tiamat, 0.1, 0.04);
    expect(barks.some(b => b.kind === 'revenge' && b.subject === 'gunner')).toBe(true);
    expect(foe.alive).toBe(true);

    tiamat.dispose();
  });

  it('builds a curved telescoping Roman tower shield that expands cleanly and blocks only front-arc incoming fire', () => {
    const scene = new THREE.Scene();
    const rig = buildTiamatShield(makeMaterials(scene), new THREE.MeshStandardMaterial());
    scene.add(rig.root);

    // Stowed vs deployed scale/offset progression
    updateTiamatShield(rig, 0, 0, 0, 0);
    rig.root.updateMatrixWorld(true);
    const boxStowed = new THREE.Box3().setFromObject(rig.root);
    const hStowed = boxStowed.max.y - boxStowed.min.y;

    updateTiamatShield(rig, 1, 0.6, 0.8, 1.0);
    rig.root.updateMatrixWorld(true);
    const boxDeployed = new THREE.Box3().setFromObject(rig.root);
    const hDeployed = boxDeployed.max.y - boxDeployed.min.y;

    expect(hDeployed).toBeGreaterThan(hStowed * 1.8);
    expect(rig.deploy).toBeCloseTo(1, 3);

    // Directional front-arc check (TIAMAT at origin facing +Z, yaw = 0)
    const origin = new THREE.Vector3(0, 0, 0);
    expect(isIncomingBlockedByShield(origin, 0, new THREE.Vector3(0, 2, 20), TIAMAT_STATS.shieldBlockHalfArc)).toBe(true);
    expect(isIncomingBlockedByShield(origin, 0, new THREE.Vector3(12, 2, 18), TIAMAT_STATS.shieldBlockHalfArc)).toBe(true);
    expect(isIncomingBlockedByShield(origin, 0, new THREE.Vector3(0, 2, -20), TIAMAT_STATS.shieldBlockHalfArc)).toBe(false);
    expect(isIncomingBlockedByShield(origin, 0, new THREE.Vector3(25, 2, -5), TIAMAT_STATS.shieldBlockHalfArc)).toBe(false);

    rig.dispose();
  });

  it('raises Siege Shield on sustained directional fire & incoming rockets, blocks front hits, drains to cooldown, and shield-charges gunner nests', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const nestA = makeEnemy(201, 0, 18, { health: 220, def: { id: 'brute' } });
    const nestB = makeEnemy(202, 2, 19, { health: 140, def: { id: 'trooper' } });
    h.alive.push(nestA, nestB);

    // 1. Incoming rocket from +Z raises the shield automatically and is blocked from the front!
    const rocketeer = makeEnemy(203, 0, 32, { health: 140, def: { id: 'rocketeer' } });
    h.alive.push(rocketeer);
    const foe = h.alliesHost.extraFoeProvider!({ e: rocketeer } as unknown as Soldier)!;
    foe.blast(new THREE.Vector3(0, 1.5, 0), 5, 110, 0.45, 'rocketeer');
    h.step(tiamat, 0.12, 0.04);
    expect(tiamat.shieldStatus.active).toBe(true);
    expect(barks.some(b => b.kind === 'shield_up')).toBe(true);

    // Wait for rocket impact -> blocked by front shield (0 HP lost, shield integrity drained!)
    const hpBeforeRocket = tiamat.health;
    const intBeforeRocket = tiamat.shieldStatus.integrity;
    h.step(tiamat, 0.45, 0.04);
    expect(tiamat.health).toBe(hpBeforeRocket);
    expect(tiamat.shieldStatus.integrity).toBeLessThan(intBeforeRocket);

    // 2. Rear hit still damages HP (shield is NOT omnidirectional invulnerability!)
    const hpBeforeRear = tiamat.health;
    tiamat.takeDamage(120, new THREE.Vector3(0, 2, -25), 'enemy_rocket');
    expect(tiamat.health).toBeLessThan(hpBeforeRear);

    // 3. Shield charge & bash flattens the gunner nest!
    tiamat.triggerShieldCharge(nestA.position, true);
    let sawWindup = false;
    let sawCharge = false;
    let sawBash = false;
    for (let i = 0; i < 90; i++) {
      h.step(tiamat, 0.04, 0.04);
      const act = tiamat.status.action;
      if (act === 'shield_charge_windup') sawWindup = true;
      if (act === 'shield_charge') sawCharge = true;
      if (act === 'shield_bash') sawBash = true;
      if (sawBash && act === 'none') break;
    }
    expect(sawWindup).toBe(true);
    expect(sawCharge).toBe(true);
    expect(sawBash).toBe(true);
    expect(barks.some(b => b.kind === 'shield_bash')).toBe(true);
    expect(nestA.alive).toBe(false);
    expect(nestB.alive).toBe(false);

    // 4. Draining integrity to 0 folds the shield away on cooldown and barks 'shield_down'
    tiamat.triggerShield(true, new THREE.Vector3(0, 2, 20));
    tiamat.yaw = 0;
    for (let i = 0; i < 12 && tiamat.shieldStatus.active; i++) {
      tiamat.takeDamage(200, new THREE.Vector3(0, 2, 20), 'enemy_rocket');
      h.step(tiamat, 0.04, 0.04);
    }
    expect(tiamat.shieldStatus.active).toBe(false);
    expect(tiamat.shieldStatus.cooldown).toBeGreaterThan(0);
    expect(barks.some(b => b.kind === 'shield_down')).toBe(true);

    tiamat.dispose();
  });

  it('solves exact ballistic arcs for hovering & moving helicopters and quadratic lead intercepts for fast jets', () => {
    const origin = new THREE.Vector3(0, 4.8, 0);
    const outVel = new THREE.Vector3();
    const outInt = new THREE.Vector3();

    // Case A: Hovering helicopter at (0, 24, 65)
    const hoverPos = new THREE.Vector3(0, 24, 65);
    const zeroVel = new THREE.Vector3();
    const solHover = solveThrownVehicleArc(origin, hoverPos, zeroVel, 19, CAR_THROW_ARC_OPTS, outVel, outInt);
    expect(solHover.feasible).toBe(true);
    const simHover = origin.clone()
      .addScaledVector(outVel, solHover.flightTime)
      .add(new THREE.Vector3(0, -0.5 * 19 * solHover.flightTime * solHover.flightTime, 0));
    expect(simHover.distanceTo(hoverPos)).toBeLessThan(0.15);

    // Case B: Moving helicopter flying laterally at 18 m/s
    const movePos = new THREE.Vector3(-25, 22, 58);
    const moveVel = new THREE.Vector3(18, 0.8, -3);
    const solMove = solveThrownVehicleArc(origin, movePos, moveVel, 19, CAR_THROW_ARC_OPTS, outVel, outInt);
    expect(solMove.feasible).toBe(true);
    const simCar = origin.clone()
      .addScaledVector(outVel, solMove.flightTime)
      .add(new THREE.Vector3(0, -0.5 * 19 * solMove.flightTime * solMove.flightTime, 0));
    const simHeli = movePos.clone().addScaledVector(moveVel, solMove.flightTime);
    expect(simCar.distanceTo(simHeli)).toBeLessThan(0.15);

    // Case C: Fast jet at 75 m/s intercepted by 260 m/s 105 mm flak shell
    const jetPos = new THREE.Vector3(-90, 62, 120);
    const jetVel = new THREE.Vector3(75, -2, -12);
    const flakInt = new THREE.Vector3();
    const solJet = solveLeadIntercept(origin, jetPos, jetVel, TIAMAT_STATS.flakSpeed, 2.5, flakInt);
    expect(solJet.feasible).toBe(true);
    const shellDist = origin.distanceTo(flakInt);
    const expectedDist = TIAMAT_STATS.flakSpeed * solJet.time;
    expect(Math.abs(shellDist - expectedDist)).toBeLessThan(0.15);
  });

  it('fetches a nearby scout car, lifts it overhead, leads a moving helicopter, and blows both up in mid-air', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Moving enemy helicopter crossing overhead at 14 m/s!
    const heliPos = new THREE.Vector3(-18, 22, 56);
    const heliVel = new THREE.Vector3(14, 0, -2);
    let heliDamage = 0;
    const heli = {
      uid: 501,
      alive: true,
      retired: false,
      position: heliPos,
      center: heliPos,
      def: { kind: 'chopper', halfLength: 4.5 },
      nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => {
        out.part = 'fuselage';
        out.distance = at.distanceTo(heliPos);
        out.point.copy(heliPos);
      },
      take: (dmg: number) => {
        heliDamage += dmg;
        if (heliDamage >= 600) {
          heli.alive = false;
          heli.retired = true;
        }
      },
    };
    h.liveVehicles.push(heli);

    // Nearby live enemy scout car (humvee) 11 m away that TIAMAT can seize and throw!
    const carPos = new THREE.Vector3(4, 0, 10);
    const seized: { current: ReturnType<typeof makeSimWreck> | null } = { current: null };
    const car = {
      uid: 502,
      alive: true,
      retired: false,
      position: carPos,
      center: carPos,
      def: { kind: 'humvee', halfLength: 2.3 },
      nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => {
        out.part = 'hull';
        out.distance = at.distanceTo(carPos);
        out.point.copy(carPos);
      },
      take: vi.fn(),
      seizeForThrow: () => {
        car.alive = false;
        car.retired = true;
        seized.current = makeSimWreck(carPos.x, carPos.z, 2.3, 1.1);
        h.wrecks.push(seized.current);
        return seized.current;
      },
    };
    h.liveVehicles.push(car);

    // Let autonomous AI detect the helicopter (no air penalty!), fetch the car, lift it, lead the heli, and hurl it!
    const actionsSeen = new Set<TiamatAction>();
    const dt = 1 / 60;
    for (let i = 0; i < 420; i++) {
      if (heli.alive) heliPos.addScaledVector(heliVel, dt);
      seized.current?.step(dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
      actionsSeen.add(tiamat.status.action);
      if (tiamat.carThrowStats.hits > 0) break;
    }

    expect(actionsSeen.has('car_pickup')).toBe(true);
    expect(actionsSeen.has('car_hold')).toBe(true);
    expect(actionsSeen.has('car_throw_release')).toBe(true);
    expect(tiamat.carThrowStats.throws).toBeGreaterThanOrEqual(1);
    expect(tiamat.carThrowStats.hits).toBe(1);
    expect(heli.alive).toBe(false);
    expect(h.discardedWrecks.length).toBe(1);
    expect(barks.some(b => b.kind === 'aircraft_spotted' && b.subject === 'heli')).toBe(true);
    expect(barks.some(b => b.kind === 'car_throw' && b.subject === 'car')).toBe(true);
    expect(barks.some(b => b.kind === 'car_hit_air' && b.subject === 'heli')).toBe(true);

    tiamat.dispose();
  });

  it('explodes and crushes on ground impact when a thrown car misses its helicopter, barking car_miss', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const heliPos = new THREE.Vector3(0, 20, 48);
    const heli = {
      uid: 601,
      alive: true,
      retired: false,
      position: heliPos,
      center: heliPos,
      def: { kind: 'chopper', halfLength: 4.5 },
      nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => {
        out.part = 'fuselage';
        out.distance = at.distanceTo(heliPos);
        out.point.copy(heliPos);
      },
      take: vi.fn(),
    };
    h.liveVehicles.push(heli);

    const wreck = makeSimWreck(0, 3.5, 2.3, 1.1);
    h.wrecks.push(wreck);

    expect(tiamat.triggerCarThrow(heli as never, wreck as never, true)).toBe(true);

    const dt = 1 / 60;
    let dodged = false;
    for (let i = 0; i < 360; i++) {
      // Helicopter yanks far out of the way right after launch so the car misses and slams the ground!
      if (!dodged && tiamat.carThrowStats.throws > 0) {
        dodged = true;
        heliPos.set(200, 80, 200);
      }
      wreck.step(dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
      if (tiamat.carThrowStats.misses > 0) break;
    }

    expect(tiamat.carThrowStats.misses).toBe(1);
    expect(h.blasts.some(b => b.source === 'ally_tiamat_car_throw')).toBe(true);
    expect(barks.some(b => b.kind === 'car_miss')).toBe(true);

    tiamat.dispose();
  });

  it('hurls a grabbed soldier at an enemy helicopter in range and damages it on mid-air impact', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    h.step(tiamat, 1.5, 0.04);

    const heliPos = new THREE.Vector3(0, 18, 42);
    let heliDmg = 0;
    const heli = {
      uid: 701,
      alive: true,
      retired: false,
      position: heliPos,
      center: heliPos,
      def: { kind: 'chopper', halfLength: 4.5 },
      nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => {
        out.part = 'fuselage';
        out.distance = at.distanceTo(heliPos);
        out.point.copy(heliPos);
      },
      take: (dmg: number) => { heliDmg += dmg; },
    };
    h.liveVehicles.push(heli);

    const soldier = makeEnemy(702, 0, 3.2, { health: 120 });
    h.alive.push(soldier);

    // Step through grab -> hold -> throw -> flight into the hovering helicopter!
    for (let i = 0; i < 200 && heliDmg === 0; i++) {
      h.ctx.time.elapsed += 1 / 60;
      tiamat.update(1 / 60);
    }

    expect(tiamat.aimLog.throws).toBeGreaterThanOrEqual(1);
    expect(heliDmg).toBeGreaterThanOrEqual(300);

    tiamat.dispose();
  });

  it('engages fast enemy jets with proximity-fused 105 mm flak airburst and swept lead eye-beams, shooting them down', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // 1. Fast enemy jet crossing at 62 m/s -> 105 mm flak airburst intercepts and shoots it down!
    let jetHp = 220;
    const jet: TiamatJetTarget = {
      alive: true,
      team: 'enemy',
      position: new THREE.Vector3(-75, 52, 110),
      velocity: new THREE.Vector3(62, 0, -4),
      applyDamage(amount: number, _pt: THREE.Vector3, _src: string, showPlayerMarker: boolean) {
        expect(showPlayerMarker).toBe(false);
        jetHp -= amount;
        if (jetHp <= 0) (this as { alive: boolean }).alive = false;
      },
    };
    h.extras.push(jet);

    const dt = 1 / 60;
    for (let i = 0; i < 260 && jet.alive; i++) {
      jet.position.addScaledVector(jet.velocity, dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }

    expect(tiamat.antiJetStats.flakFired).toBeGreaterThanOrEqual(1);
    expect(tiamat.antiJetStats.flakHits).toBeGreaterThanOrEqual(1);
    expect(tiamat.antiJetStats.jetsDowned).toBeGreaterThanOrEqual(1);
    expect(jet.alive).toBe(false);
    expect(barks.some(b => b.kind === 'aircraft_spotted' && b.subject === 'jet')).toBe(true);
    expect(barks.some(b => b.kind === 'anti_jet' && b.subject === 'jet')).toBe(true);

    // 2. Second jet while flak is on cooldown -> swept lead Red Eye-Beams hit it!
    let jet2Hp = 500;
    const jet2: TiamatJetTarget = {
      alive: true,
      team: 'enemy',
      position: new THREE.Vector3(-45, 42, 85),
      velocity: new THREE.Vector3(48, 0, -3),
      applyDamage(amount: number, _pt: THREE.Vector3, _src: string, showPlayerMarker: boolean) {
        expect(showPlayerMarker).toBe(false);
        jet2Hp -= amount;
        if (jet2Hp <= 0) (this as { alive: boolean }).alive = false;
      },
    };
    h.extras.length = 0;
    h.extras.push(jet2);
    // Keep flak on cooldown and eye-beam ready so TIAMAT sweeps beams at jet2
    const tiamatAny = tiamat as unknown as { flakCooldown: number; eyebeamCooldown: number; heavyRecovery: number };
    tiamatAny.flakCooldown = 20;
    tiamatAny.eyebeamCooldown = 0;
    tiamatAny.heavyRecovery = 0;

    for (let i = 0; i < 220 && tiamat.antiJetStats.beamHits === 0; i++) {
      jet2.position.addScaledVector(jet2.velocity, dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    expect(tiamat.antiJetStats.beamHits).toBeGreaterThanOrEqual(1);

    tiamat.dispose();
  });

  it('wires player_shot, hurt, and low_health voice hooks cleanly with TiamatSubject', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Player shoots TIAMAT -> radio.bark('player_shot', ..., 'player')
    const hit = h.alliesHost.shootableProvider!(
      new THREE.Vector3(0, 2.2, 10),
      new THREE.Vector3(0, 0, -1),
      40,
    );
    expect(hit).not.toBeNull();
    hit!.hit(45, hit!.point, new THREE.Vector3(0, 0, -1), 'rifle', false);
    expect(barks.some(b => b.kind === 'player_shot' && b.subject === 'player')).toBe(true);

    // Heavy damage triggers 'hurt'; dropping below 35% HP triggers 'low_health'
    tiamat.takeDamage(500, new THREE.Vector3(0, 2, -20), 'tank_gun');
    expect(barks.some(b => b.kind === 'hurt' && b.subject === 'tank')).toBe(true);

    tiamat.takeDamage(6500, new THREE.Vector3(0, 2, -20), 'tank_gun');
    expect(tiamat.alive).toBe(true);
    expect(tiamat.health / tiamat.maxHealth).toBeLessThan(0.35);
    expect(barks.some(b => b.kind === 'low_health')).toBe(true);

    tiamat.dispose();
  });
});

describe('TIAMAT Upgrades (rockets, rage, jet swat, head track, idle antics, voice, scutum)', () => {
  it('blocks incoming enemy rockets with the raised shield and barks rocket_block', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0); // facing +Z
    tiamat.rocketCatchChance = 0; // force shield block
    const startHp = tiamat.health;

    // Enemy rocketeer fires a visible rocket straight at TIAMAT from +Z
    const rocketeer = makeEnemy(101, 0, 22, { def: { id: 'rocketeer' } });
    h.alive.push(rocketeer);
    const rocket: LiveRocketLike = {
      live: true,
      serial: 1001,
      kind: 'rocket',
      team: 'enemy',
      source: 'rocketeer_rpg',
      damage: 140,
      position: new THREE.Vector3(0, 2.2, 11),
      velocity: new THREE.Vector3(0, 0, -28),
    };
    h.liveRockets.push(rocket);

    const dt = 1 / 60;
    for (let i = 0; i < 40 && rocket.live; i++) {
      rocket.position.addScaledVector(rocket.velocity, dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }

    expect(rocket.live).toBe(false);
    expect(tiamat.rocketStats.blocked).toBeGreaterThanOrEqual(1);
    expect(tiamat.health).toBe(startHp);
    expect(barks.some(b => b.kind === 'rocket_block' && b.subject === 'rocketeer')).toBe(true);

    tiamat.dispose();
  });

  it('catches an incoming enemy rocket mid-air, holds it, and throws it back with rocket_catch & rocket_return', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0); // facing +Z
    tiamat.rocketCatchChance = 1; // force claw catch

    const rocketeer = makeEnemy(102, 0, 26, { def: { id: 'rocketeer' } });
    h.alive.push(rocketeer);

    const rocket: LiveRocketLike = {
      live: true,
      serial: 1002,
      kind: 'rocket',
      team: 'enemy',
      source: 'rocketeer_rpg',
      damage: 140,
      position: new THREE.Vector3(0, 2.3, 6.5),
      velocity: new THREE.Vector3(0, 0, -24),
    };
    h.liveRockets.push(rocket);

    const dt = 1 / 60;
    let sawHeldRocket = false;
    let sawCatchAction = false;
    let sawReturnAction = false;
    for (let i = 0; i < 140; i++) {
      if (rocket.live) rocket.position.addScaledVector(rocket.velocity, dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
      const act = (tiamat as unknown as { action: TiamatAction }).action;
      if (act === 'rocket_catch') sawCatchAction = true;
      if (act === 'rocket_return') sawReturnAction = true;
      if (tiamat.model.root.getObjectByName('tiamat_held_rocket')?.visible) {
        sawHeldRocket = true;
      }
      if (tiamat.rocketStats.returned >= 1) break;
    }

    expect(rocket.live).toBe(false);
    expect(sawCatchAction).toBe(true);
    expect(sawReturnAction).toBe(true);
    expect(sawHeldRocket).toBe(true);
    expect(tiamat.rocketStats.caught).toBeGreaterThanOrEqual(1);
    expect(tiamat.rocketStats.returned).toBeGreaterThanOrEqual(1);
    expect(barks.some(b => b.kind === 'rocket_catch' && b.subject === 'rocketeer')).toBe(true);
    expect(barks.some(b => b.kind === 'rocket_return' && b.subject === 'rocketeer')).toBe(true);

    const retProj = h.spawnedProjectiles.find(p => p.source === 'ally_tiamat_rocket_return');
    expect(retProj).toBeDefined();
    expect(retProj!.team).toBe('player');
    expect(retProj!.velocity.z).toBeGreaterThan(20); // hurled back toward +Z rocketeer

    tiamat.dispose();
  });

  it('catches player-fired rockets headed at him and throws them at an enemy (subject player, never back at player)', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    // Player stands at -Z, enemy stands at +Z
    h.ctx.player.position.set(0, 0, -14);
    h.ctx.player.eye.set(0, 1.7, -14);
    const enemy = makeEnemy(103, 0, 28, { def: { id: 'trooper' } });
    h.alive.push(enemy);

    // Player rocket flying from -Z toward TIAMAT
    const pRocket: LiveRocketLike = {
      live: true,
      serial: 1003,
      kind: 'rocket',
      team: 'player',
      source: 'rpg',
      damage: 220,
      position: new THREE.Vector3(0, 2.2, -3.5),
      velocity: new THREE.Vector3(0, 0, 32),
    };
    const caught = h.alliesHost.interceptRocket!(pRocket);
    expect(caught).toBe(true);
    expect(pRocket.live).toBe(false);
    expect(tiamat.rocketStats.playerCaught).toBe(1);
    expect(barks.some(b => b.kind === 'rocket_catch' && b.subject === 'player')).toBe(true);

    const dt = 1 / 60;
    for (let i = 0; i < 120 && tiamat.rocketStats.returned === 0; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }

    expect(tiamat.rocketStats.returned).toBe(1);
    expect(barks.some(b => b.kind === 'rocket_return' && b.subject === 'player')).toBe(true);
    const retProj = h.spawnedProjectiles.find(p => p.source === 'ally_tiamat_rocket_return');
    expect(retProj).toBeDefined();
    // Returned toward +Z enemy, NEVER toward -Z player
    expect(retProj!.velocity.z).toBeGreaterThan(20);

    tiamat.dispose();
  });

  it('TiamatRageState handles enter/exit hysteresis and Boss Phase-2 permanent lock cleanly', () => {
    const allyRage = new TiamatRageState(DEFAULT_TIAMAT_RAGE_CONFIG);
    expect(allyRage.active).toBe(false);
    expect(allyRage.moveSpeedMult).toBe(1);

    // 31% HP -> stays calm
    expect(allyRage.step(0.31, 0.1, 1.0).entered).toBe(false);
    expect(allyRage.active).toBe(false);

    // 30% HP -> enters rage once
    const entered = allyRage.step(0.30, 0.25, 2.0);
    expect(entered.entered).toBe(true);
    expect(allyRage.active).toBe(true);
    expect(allyRage.entries).toBe(1);
    expect(allyRage.moveSpeedMult).toBeGreaterThan(1.1);
    expect(allyRage.cooldownTickMult).toBeGreaterThan(1.2);
    expect(allyRage.heavyRecoveryMult).toBeLessThan(0.8);
    expect(allyRage.intensity).toBeGreaterThan(0.4);

    // 40% HP (between 30% and 45%) -> hysteresis keeps rage active
    expect(allyRage.step(0.40, 0.25, 3.0).exited).toBe(false);
    expect(allyRage.active).toBe(true);

    // 46% HP -> exits rage cleanly
    expect(allyRage.step(0.46, 0.25, 4.0).exited).toBe(true);
    expect(allyRage.active).toBe(false);

    // Boss Phase 2 preset: exitFraction > 1 locks rage permanently once entered
    const bossPhase2 = new TiamatRageState({ ...DEFAULT_TIAMAT_RAGE_CONFIG, exitFraction: 1.1 });
    expect(bossPhase2.step(0.28, 0.1, 10.0).entered).toBe(true);
    expect(bossPhase2.step(1.0, 0.1, 11.0).exited).toBe(false);
    expect(bossPhase2.active).toBe(true);
  });

  it('enters low-health rage on controller, barks rage once, boosts glow, and ticks cooldowns faster', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    const dt = 1 / 60;
    h.ctx.time.elapsed += dt;
    tiamat.update(dt);
    const modelAny = tiamat.model as unknown as {
      eyeFlareMat: THREE.MeshBasicMaterial;
      furnaceMat: THREE.MeshBasicMaterial;
      furnaceGroup: THREE.Group;
    };
    const calmEyeR = modelAny.eyeFlareMat.color.r;

    // Drop HP below 30% (accounting for TIAMAT's 0.65 body armor mitigation)
    tiamat.takeDamage(tiamat.maxHealth * 1.15, new THREE.Vector3(0, 2, 10), 'tank_gun');
    expect(tiamat.health / tiamat.maxHealth).toBeLessThanOrEqual(0.30);

    // Seed a cooldown to verify accelerated tick rate
    const tAny = tiamat as unknown as { eyebeamCooldown: number };
    tAny.eyebeamCooldown = 10;
    for (let i = 0; i < 60; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }

    expect(tiamat.rageStatus.active).toBe(true);
    expect(tiamat.rageStatus.intensity).toBeGreaterThan(0.8);
    expect(barks.filter(b => b.kind === 'rage').length).toBe(1);
    expect(modelAny.eyeFlareMat.color.r).toBeGreaterThan(calmEyeR + 0.8);
    expect(modelAny.furnaceGroup.visible).toBe(true);
    expect(modelAny.furnaceMat.color.r).toBeGreaterThan(2.5);
    // 1 second of rage ticks ~1.48 s off cooldown (so < 8.7 s left vs 9.0 s calm)
    expect(tAny.eyebeamCooldown).toBeLessThan(8.7);

    // Heal past 45% -> leaves rage
    tiamat.health = tiamat.maxHealth * 0.60;
    h.ctx.time.elapsed += dt;
    tiamat.update(dt);
    expect(tiamat.rageStatus.active).toBe(false);

    tiamat.dispose();
  });

  it('solves low-pass jet swat leaps and claws an enemy jet out of the sky (plus jet_swat_miss on miss)', () => {
    // 1. Pure solver checks
    const sol: JetSwatSolution = {
      feasible: false,
      interceptTime: 0,
      airDuration: 0,
      peakY: 0,
      intercept: new THREE.Vector3(),
      landing: new THREE.Vector3(),
    };
    const ok = solveJetSwatLeap(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-42, 13.5, 10),
      new THREE.Vector3(38, 0, 0),
      JET_SWAT_OPTS,
      sol,
    );
    expect(ok).toBe(true);
    expect(sol.feasible).toBe(true);
    expect(sol.peakY).toBeGreaterThan(8);

    // Too high (65 m altitude) -> infeasible
    const tooHigh = solveJetSwatLeap(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-40, 65, 10),
      new THREE.Vector3(40, 0, 0),
      JET_SWAT_OPTS,
      sol,
    );
    expect(tooHigh).toBe(false);

    // 2. Full controller autonomous jet swat hit
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    let jetHp = 600;
    const lowJet: TiamatJetTarget = {
      alive: true,
      team: 'enemy',
      position: new THREE.Vector3(-40, 12.5, 9),
      velocity: new THREE.Vector3(38, 0, 0),
      applyDamage(amount: number) {
        jetHp -= amount;
        if (jetHp <= 0) (this as { alive: boolean }).alive = false;
      },
    };
    h.extras.push(lowJet);

    const dt = 1 / 60;
    for (let i = 0; i < 180 && lowJet.alive; i++) {
      lowJet.position.addScaledVector(lowJet.velocity, dt);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }

    expect(tiamat.jetSwatStats.attempts).toBeGreaterThanOrEqual(1);
    expect(tiamat.jetSwatStats.hits).toBeGreaterThanOrEqual(1);
    expect(lowJet.alive).toBe(false);
    expect(barks.some(b => b.kind === 'jet_swat' && b.subject === 'jet')).toBe(true);

    // 3. Jet suddenly veers out of reach mid-leap -> lands with jet_swat_miss
    for (let i = 0; i < 120; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    const dodgyJet: TiamatJetTarget = {
      alive: true,
      team: 'enemy',
      position: new THREE.Vector3(tiamat.position.x - 40, 12.5, tiamat.position.z + 9),
      velocity: new THREE.Vector3(38, 0, 0),
      applyDamage() {},
    };
    h.extras.length = 0;
    h.extras.push(dodgyJet);
    const launched = tiamat.triggerJetSwat(dodgyJet, true);
    expect(launched).toBe(true);
    // Jet climbs away out of claw range
    dodgyJet.position.y = 85;
    for (let i = 0; i < 180 && tiamat.jetSwatStats.misses === 0; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    expect(tiamat.jetSwatStats.misses).toBeGreaterThanOrEqual(1);
    expect(barks.some(b => b.kind === 'jet_swat_miss' && b.subject === 'jet')).toBe(true);

    tiamat.dispose();
  });

  it('tracks attack targets and radio.talkLookPoint() with head & eyes without aiming weapons at player', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0); // facing +Z
    // Keep player close by so TIAMAT stays facing +Z instead of walking to follow
    h.ctx.player.position.set(0, 0, 5);
    h.ctx.player.eye.set(0, 1.7, 5);

    // Player stands off to TIAMAT's left (+X, +Z) and talks to him
    const talkPt = new THREE.Vector3(8, 1.8, 5);
    tiamat.radio.talkLookPoint = () => talkPt;

    const dt = 1 / 60;
    for (let i = 0; i < 45; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    // Head turned positively toward +X player
    expect(tiamat.model.headLookYaw).toBeGreaterThan(0.35);
    expect((tiamat as unknown as { poseInput: TiamatPoseInput }).poseInput.talkLook).toBe(true);
    expect((tiamat as unknown as { poseInput: TiamatPoseInput }).poseInput.aimPoint).toBeNull();

    // When mid-attack (eyebeam_charge) on an enemy to his right (-X), head tracks the enemy, ignoring talkLookPoint
    const enemy = makeEnemy(104, -14, 18, { def: { id: 'trooper' } });
    h.alive.push(enemy);
    const tAny = tiamat as unknown as {
      action: TiamatAction;
      beamTargetCurr: THREE.Vector3;
      actionTimer: number;
      poseInput: TiamatPoseInput;
    };
    tAny.action = 'eyebeam_charge';
    tAny.actionTimer = 0.2;
    tAny.beamTargetCurr.copy(enemy.position);

    let minHeadYaw = Infinity;
    for (let i = 0; i < 30; i++) {
      tAny.action = 'eyebeam_charge';
      tAny.actionTimer = 0.2;
      tAny.beamTargetCurr.set(-14, 1.4, 18);
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
      if (tiamat.model.headLookYaw < minHeadYaw) minHeadYaw = tiamat.model.headLookYaw;
    }
    expect(tAny.poseInput.talkLook).toBe(false);
    expect(minHeadYaw).toBeLessThan(-0.2);

    tiamat.dispose();
  });

  it('performs between-waves idle antics (sit, kick corpse, clean claw), barks, respects follow bounds, and breaks off on threat', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    h.ctx.player.position.set(0, 0, -6);

    // 1. Sit on a nearby wreck
    const wreckRoot = new THREE.Group();
    wreckRoot.position.set(4, 0, 3);
    h.wrecks.push({
      root: wreckRoot,
      halfWidth: 1.4,
      halfLength: 2.2,
      toss: vi.fn(),
    });
    expect(tiamat.triggerIdleAntic('sit', true)).toBe(true);
    const dt = 1 / 60;
    for (let i = 0; i < 150 && (tiamat as unknown as { action: TiamatAction }).action !== 'idle_sit'; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    expect((tiamat as unknown as { action: TiamatAction }).action).toBe('idle_sit');
    expect(barks.some(b => b.kind === 'idle_sit')).toBe(true);

    // Breaking off immediately when a hostile appears
    const foe = makeEnemy(105, 0, 20, { def: { id: 'trooper' } });
    h.alive.push(foe);
    h.ctx.time.elapsed += dt;
    tiamat.update(dt);
    expect((tiamat as unknown as { action: TiamatAction }).action).not.toBe('idle_sit');

    // Clear enemy for kick test
    h.alive.length = 0;

    // 2. Kick a nearby corpse -> calls gore.punt and barks idle_kick
    h.corpses.push(new THREE.Vector3(tiamat.position.x + 2.5, 0, tiamat.position.z + 2.5));
    expect(tiamat.triggerIdleAntic('kick', true)).toBe(true);
    for (let i = 0; i < 180 && h.punts.length === 0; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    expect(h.punts.length).toBeGreaterThanOrEqual(1);
    expect(barks.some(b => b.kind === 'idle_kick')).toBe(true);

    // 3. Clean claw -> barks idle_clean and breaks off if player runs away past followResumeDist
    expect(tiamat.triggerIdleAntic('clean', true)).toBe(true);
    h.ctx.time.elapsed += dt;
    tiamat.update(dt);
    expect((tiamat as unknown as { action: TiamatAction }).action).toBe('idle_clean');
    expect(barks.some(b => b.kind === 'idle_clean')).toBe(true);

    // Move followed player far away -> TIAMAT breaks off idle_clean immediately to follow
    h.ctx.player.position.set(0, 0, -40);
    h.ctx.time.elapsed += dt;
    tiamat.update(dt);
    expect((tiamat as unknown as { action: TiamatAction }).action).not.toBe('idle_clean');

    // Also verify far-away corpse outside player follow leash is NOT picked
    h.corpses.length = 0;
    h.corpses.push(new THREE.Vector3(tiamat.position.x + 10, 0, tiamat.position.z + 10));
    h.ctx.player.position.set(tiamat.position.x, 0, tiamat.position.z - 12);
    expect(tiamat.triggerIdleAntic('kick', false)).toBe(false);

    tiamat.dispose();
  });

  it('wires radio.healthShare, passes TiamatSubject on throw/kill/melee/eyebeam, and shares threat->subjects mapping', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    const barks: Array<{ kind: TiamatLineKind; subject?: TiamatSubject }> = [];
    const origBark = tiamat.radio.bark.bind(tiamat.radio);
    tiamat.radio.bark = vi.fn((kind, origin, force, subject) => {
      barks.push({ kind, subject });
      return origBark(kind, origin, force, subject);
    });

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    expect(typeof tiamat.radio.healthShare).toBe('function');
    expect(tiamat.radio.healthShare!()).toBeCloseTo(1, 3);
    tiamat.health = tiamat.maxHealth * 0.5;
    expect(tiamat.radio.healthShare!()).toBeCloseTo(0.5, 3);

    // Unified subject mapping between threat.ts and subjects.ts
    expect(subjectForVehicleKind('tank')).toBe(tiamatSubjectOfVehicleKind('tank'));
    expect(subjectForVehicleKind('chopper')).toBe(tiamatSubjectOfVehicleKind('chopper'));
    expect(subjectForVehicleKind('humvee')).toBe(tiamatSubjectOfVehicleKind('humvee'));
    expect(subjectForEnemyId('rocketeer')).toBe('rocketeer');
    expect(subjectForEnemyId('brute')).toBe('gunner');

    // Verify melee & kill pass subjects (brute -> 'gunner')
    const brute = makeEnemy(106, 0, 4.0, { health: 50, def: { id: 'brute' } });
    h.alive.push(brute);
    const dt = 1 / 60;
    for (let i = 0; i < 60 && brute.alive; i++) {
      h.ctx.time.elapsed += dt;
      tiamat.update(dt);
    }
    expect(barks.some(b => (b.kind === 'melee' || b.kind === 'kill') && b.subject === 'gunner')).toBe(true);

    tiamat.dispose();
  });

  it('builds a curved Roman scutum with genuine cylindrical curvature, umbo, crimson field, and thin inset glow lines', () => {
    const scene = new THREE.Scene();
    const materials = makeMaterials(scene);
    const gearMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
    const rig = buildTiamatShield(materials, gearMat);

    updateTiamatShield(rig, 0, 0, 0, 0);
    const stowedBox = new THREE.Box3().setFromObject(rig.root);
    const stowedSize = stowedBox.getSize(new THREE.Vector3());

    updateTiamatShield(rig, 1, 0.35, 1, 0);
    rig.root.updateMatrixWorld(true);
    const deployedBox = new THREE.Box3().setFromObject(rig.root);
    const deployedSize = deployedBox.getSize(new THREE.Vector3());

    // Deployed scutum expands tall (~2.2m) & wide (~1.4m) with genuine barrel depth (>0.32m)
    expect(deployedSize.y).toBeGreaterThan(stowedSize.y * 1.6);
    expect(deployedSize.x).toBeGreaterThan(1.25);
    expect(deployedSize.z).toBeGreaterThan(0.32);

    // Verify real cylindrical curvature on the deployed scutum:
    // outer front vertices at center (|x| < 0.12) sit measurably further +Z than flank wing outer edges (|x| > 0.55)
    let centerMaxZ = -Infinity;
    let wingMaxZ = -Infinity;
    let totalVerts = 0;
    const v = new THREE.Vector3();
    rig.carriage.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.getAttribute('position');
      if (!pos) return;
      totalVerts += pos.count;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        // Carriage local Z: approximate via world transform relative to carriage origin
        rig.carriage.worldToLocal(v);
        if (Math.abs(v.x) < 0.12) centerMaxZ = Math.max(centerMaxZ, v.z);
        if (Math.abs(v.x) > 0.55) wingMaxZ = Math.max(wingMaxZ, v.z);
      }
    });
    expect(totalVerts).toBeGreaterThan(1500);
    expect(centerMaxZ - wingMaxZ).toBeGreaterThan(0.22);

    rig.dispose();
    gearMat.dispose();
  });
});



describe('TIAMAT in co-op (presentation, hit shape)', () => {
  it('alone, records nothing: the tap is off and nothing is told', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 20), 0);
    h.step(tiamat, 1.0, 0.05);
    expect(tiamat.tap.on).toBe(false);
    expect(tiamat.tap.take()).toBeNull();
    expect(tiamat.presenter).toBeNull();
    tiamat.dispose();
  });

  it('another player\'s shot, as the host applies it, does what the host player\'s own does', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 20), 0);
    const chest = tiamat.model.glowWeakspotWorldCenter(0, new THREE.Vector3());
    const from = chest.clone().add(new THREE.Vector3(0, 0, 14));
    const dir = chest.clone().sub(from).normalize();
    const hp = tiamat.health;
    expect(tiamat.applyRemoteShot(from, dir, 100, 60, 'smg')).toBe('weak');
    expect(hp - tiamat.health).toBe(60);
    const low = new THREE.Vector3(0, 1.0, 0);
    expect(tiamat.applyRemoteShot(low, new THREE.Vector3(0, 0, 1), 100, 120, 'smg')).toBe('armour');
    expect(hp - tiamat.health).toBe(60);
    expect(tiamat.applyRemoteShot(new THREE.Vector3(30, 1, 0), new THREE.Vector3(0, 0, 1), 100, 120, 'smg')).toBeNull();
    tiamat.triggerShield(true, from);
    expect(tiamat.applyRemoteShot(from, dir, 100, 60, 'smg')).toBe('shield');
    expect(hp - tiamat.health).toBe(60);
    tiamat.dispose();
  });

  it('a guest\'s copy posed from his pose is shot where he is: same weak spot, same armour', async () => {
    const { TiamatPuppet } = await import('./puppet');
    const { createPoseState } = await import('./presentation');
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(4, 0, 20), 0.7);
    h.step(tiamat, 0.5, 0.05);
    const puppet = new TiamatPuppet(h.ctx, h.materials);
    puppet.onShot = () => {};
    puppet.show();
    const pose = tiamat.fillPose(createPoseState());
    for (let i = 0; i < 10; i++) puppet.present(pose, 0.05);
    const chest = tiamat.model.glowWeakspotWorldCenter(0, new THREE.Vector3());
    const from = chest.clone().add(new THREE.Vector3(Math.sin(tiamat.yaw) * 14, 0, Math.cos(tiamat.yaw) * 14));
    const dir = chest.clone().sub(from).normalize();
    const mine = puppet.raycast(from, dir, 100);
    expect(mine?.weakspot).toBe(true);
    expect(mine!.point.distanceTo(chest)).toBeLessThan(0.5);
    const leg = puppet.raycast(new THREE.Vector3(tiamat.position.x, tiamat.position.y + 1, tiamat.position.z - 20), new THREE.Vector3(0, 0, 1), 100);
    expect(leg?.weakspot).toBe(false);
    puppet.dispose();
    tiamat.dispose();
  });
});

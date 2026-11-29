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
import { isStationaryTiamatAction, TiamatAlly, TIAMAT_STATS, type TiamatAction } from './controller';
import { TIAMAT_COMBAT_LINES, TiamatLinePicker, type TiamatLineKind } from './lines';
import { TiamatModel, type TiamatClawAction, type TiamatPoseInput } from './model';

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
  return {
    uid,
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
    def: { id: 'trooper' },
    char: { root },
    ...opts,
  };
}

function makeTiamatHarness() {
  const scene = new THREE.Scene();
  const materials = makeMaterials(scene);
  const alive: FakeEnemy[] = [];
  const appliedDamage: { enemy: FakeEnemy; info: DamageInfo; airborneAtHit: boolean; velAtHit: THREE.Vector3; verticalAtHit: number }[] = [];
  const blasts: { at: THREE.Vector3; source: string; selfDamage: number }[] = [];
  const sounds: string[] = [];
  const tracers: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[] = [];
  const tossedWrecks: THREE.Vector3[] = [];
  const liveVehicles: Array<{
    uid: number;
    alive: boolean;
    retired: boolean;
    position: THREE.Vector3;
    def: { kind: string; halfLength: number };
    nearest: (at: THREE.Vector3, out: { part: unknown; distance: number; point: THREE.Vector3 }) => void;
    take: (dmg: number, part: unknown, source: string, at: THREE.Vector3) => void;
  }> = [];
  const wrecks: Array<{
    root: THREE.Group;
    halfLength: number;
    toss: (vel: THREE.Vector3) => void;
  }> = [];
  const registeredTargets = new Set<unknown>();
  const outpostSoldiers: Array<{ e: { id: string; position: THREE.Vector3 }; foe: Foe | null }> = [];
  const alliesHost: { extraFoeProvider: ((soldier: Soldier) => Foe | null) | null } = {
    extraFoeProvider: null,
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
      explosion: vi.fn(),
      beam: vi.fn(),
      heatShimmer: vi.fn(),
      arc: vi.fn(),
      inhale: vi.fn(),
    },
    combat: {
      explode: vi.fn((at: THREE.Vector3, spec: { source: string; selfDamage?: number }) => {
        blasts.push({ at: at.clone(), source: spec.source, selfDamage: spec.selfDamage ?? 1 });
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
        registerFriendlyTarget: (t: unknown) => registeredTargets.add(t),
        unregisterFriendlyTarget: (t: unknown) => registeredTargets.delete(t),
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
    sounds,
    tracers,
    liveVehicles,
    wrecks,
    tossedWrecks,
    registeredTargets,
    alliesHost,
    outpostSoldiers,
    commsLines,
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
        vulcanPitch: 0,
        vulcanYaw: 0,
        vulcanSpinRate: clawAction === 'vulcan_fire' ? 1 : 0,
        clawAction,
        clawPhase: 0.5,
        clawGrip: clawAction === 'grab_hold' ? 1 : 0.2,
        hitFlash: 0,
        palmShotPhase: clawAction === 'idle' ? 0.35 : 0,
        palmChargeLevel: clawAction === 'palm_charge' ? 0.8 : 0,
      };
      model.update(0.05, pose);
    }

    // Verify anchor world positions in grab_hold pose
    model.update(0.1, {
      speed: 8.5, charging: true, headYaw: 0, headPitch: 0, jawOpen: 0.9, eyeRage: 1,
      howitzerYaw: 0, howitzerPitch: 0.1, vulcanPitch: 0, vulcanYaw: 0, vulcanSpinRate: 1,
      clawAction: 'grab_hold', clawPhase: 0.5, clawGrip: 1, hitFlash: 0,
    });

    const eyeL = model.leftEyeWorld(new THREE.Vector3());
    const eyeR = model.rightEyeWorld(new THREE.Vector3());
    const howitzerMuzzle = model.howitzerMuzzle(new THREE.Vector3());
    const howitzerBore = model.howitzerBore(new THREE.Vector3());
    const vulcanMuzzle = model.vulcanMuzzle(new THREE.Vector3());
    const vulcanBore = model.vulcanBore(new THREE.Vector3());
    const clawGrip = model.clawGripWorld(new THREE.Vector3());
    const leftPalm = model.leftPalmWorld(new THREE.Vector3());

    expect(eyeL.y).toBeGreaterThan(2.9);
    expect(eyeR.y).toBeGreaterThan(2.9);
    expect(eyeL.distanceTo(eyeR)).toBeGreaterThan(0.1);
    expect(eyeL.distanceTo(eyeR)).toBeLessThan(0.22);

    expect(howitzerMuzzle.y).toBeGreaterThan(2.8);
    expect(howitzerBore.z).toBeGreaterThan(0.8);
    expect(vulcanMuzzle.x).toBeLessThan(-0.5);
    expect(vulcanBore.z).toBeGreaterThan(0.7);

    expect(clawGrip.x).toBeGreaterThan(0.5);
    expect(clawGrip.y).toBeGreaterThan(2.0);
    expect(leftPalm.x).toBeGreaterThan(0.5);
    expect(leftPalm.y).toBeGreaterThan(1.8);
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

    // Enemy shoots TIAMAT -> tracer emitted & TIAMAT takes damage
    const hpBefore = tiamat.health;
    foe!.shotAt(new THREE.Vector3(0, 1.5, 50), 100, 0.5, 'trooper');
    expect(tiamat.health).toBeLessThan(hpBefore);
    expect(h.tracers.some(t => t.kind === 'enemy')).toBe(true);

    // Enemy rocketeer launches RPG blast at TIAMAT -> delayed rocket damage lands!
    const hpBeforeRocket = tiamat.health;
    foe!.blast(new THREE.Vector3(0, 1.0, 20), 5, 120, 0.25, 'rocketeer');
    h.step(tiamat, 0.35, 0.05);
    expect(tiamat.health).toBeLessThan(hpBeforeRocket);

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
    expect(h.sounds).toContain('armour_crunch');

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

    // Wait out deploy cooldown; place player FAR (> 65 m) away -> combat bark stays silent!
    h.ctx.player.position.set(0, 0, -140);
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
});

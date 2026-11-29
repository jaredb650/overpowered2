/**
 * Unit tests for **TIAMAT** — Council Annihilation Engine (`src/allies/tiamat/`):
 *   - Bespoke 3D model hierarchy, twin distinct eye-beam sockets, 105 mm shoulder howitzer,
 *     30 mm arm vulcan, siege grab claw, and procedural jaw/stride animation.
 *   - Combat line bank completeness and non-repeating picker.
 *   - Autonomous AI: fast charge movement, twin red eye-beams (2 simultaneous pooled slots),
 *     humanoid grab-and-throw (`pinned`/`carried` + kinetic bowl impact), crowd-ragdoll melee &
 *     vehicle flipping (`wreck.toss`), shoulder 105 mm howitzer, and 30 mm arm minigun.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo } from '../../core/contracts';
import { activeRedBeamCount } from '../../fx/recipes/redBeam';
import { ModelMaterials } from '../../progression/modelkit';
import { TiamatAlly, TIAMAT_STATS } from './controller';
import { TIAMAT_COMBAT_LINES, TiamatLinePicker, type TiamatLineKind } from './lines';
import { TiamatModel, type TiamatPoseInput } from './model';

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
  yaw: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  push: THREE.Vector3;
  def: { id: string; boss?: unknown };
  char: { root: THREE.Group };
}

function makeEnemy(uid: number, x: number, z: number, opts?: Partial<FakeEnemy>): FakeEnemy {
  const pos = new THREE.Vector3(x, 0, z);
  const root = new THREE.Group();
  root.position.copy(pos);
  return {
    uid,
    alive: true,
    health: 120,
    isBoss: false,
    dyingKind: 'none',
    pinned: false,
    carried: false,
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
  const appliedDamage: { enemy: FakeEnemy; info: DamageInfo }[] = [];
  const blasts: { at: THREE.Vector3; source: string; selfDamage: number }[] = [];
  const sounds: string[] = [];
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

  const time = { elapsed: 0, dt: 1 / 60, playerDt: 1 / 60 };

  const ctx = {
    time,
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
      tracer: vi.fn(),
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
        appliedDamage.push({ enemy: e, info: { ...info, point: info.point.clone(), dir: info.dir.clone() } });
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
    liveVehicles,
    wrecks,
    tossedWrecks,
    registeredTargets,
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
  it('builds a bespoke horned ogre-robot rig with distinct twin eyes, 105mm shoulder howitzer, 30mm vulcan, and siege claw', () => {
    const scene = new THREE.Scene();
    const model = new TiamatModel(makeMaterials(scene));
    scene.add(model.root);

    const pose: TiamatPoseInput = {
      speed: 8.5,
      charging: true,
      headYaw: 0,
      headPitch: 0,
      jawOpen: 0.9,
      eyeRage: 1,
      howitzerYaw: 0,
      howitzerPitch: 0.1,
      vulcanPitch: 0,
      vulcanYaw: 0,
      vulcanSpinRate: 1,
      clawAction: 'grab_hold',
      clawPhase: 0.5,
      clawGrip: 1,
      hitFlash: 0,
    };
    model.update(0.1, pose);

    const eyeL = model.leftEyeWorld(new THREE.Vector3());
    const eyeR = model.rightEyeWorld(new THREE.Vector3());
    const howitzerMuzzle = model.howitzerMuzzle(new THREE.Vector3());
    const howitzerBore = model.howitzerBore(new THREE.Vector3());
    const vulcanMuzzle = model.vulcanMuzzle(new THREE.Vector3());
    const vulcanBore = model.vulcanBore(new THREE.Vector3());
    const clawGrip = model.clawGripWorld(new THREE.Vector3());

    // Twin eye sockets sit side-by-side inside TIAMAT's small, realistic Juggernaut-scale helmet (~3.0 m eye height)
    expect(eyeL.y).toBeGreaterThan(2.9);
    expect(eyeR.y).toBeGreaterThan(2.9);
    expect(eyeL.distanceTo(eyeR)).toBeGreaterThan(0.1);
    expect(eyeL.distanceTo(eyeR)).toBeLessThan(0.22);

    // Shoulder 105 mm howitzer & forearm 30 mm vulcan both point forward (+Z)
    expect(howitzerMuzzle.y).toBeGreaterThan(2.8);
    expect(howitzerBore.z).toBeGreaterThan(0.8);
    expect(vulcanMuzzle.x).toBeLessThan(-0.5);
    expect(vulcanBore.z).toBeGreaterThan(0.7);

    // Left siege claw lifts high when holding an enemy
    expect(clawGrip.x).toBeGreaterThan(0.5);
    expect(clawGrip.y).toBeGreaterThan(2.0);
  });

  it('defines combat lines across every category with unique IDs and non-repeating selection', () => {
    const ids = TIAMAT_COMBAT_LINES.map(l => l.id);
    expect(new Set(ids).size).toBe(TIAMAT_COMBAT_LINES.length);
    const kinds: TiamatLineKind[] = ['deploy', 'eyebeam', 'throw', 'melee', 'vehicle', 'howitzer', 'minigun', 'kill'];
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

describe('TIAMAT Autonomous Ally Combat', () => {
  it('deploys cleanly, registers as a FriendlyGroundTarget, and charges quickly toward enemies', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);

    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    expect(tiamat.deployed).toBe(true);
    expect(tiamat.alive).toBe(true);
    expect(tiamat.health).toBe(TIAMAT_STATS.maxHealth);
    expect(h.registeredTargets.size).toBe(1);

    // Enemy 45 m ahead -> TIAMAT charges fast (> 8 m/s)
    h.alive.push(makeEnemy(1, 0, 45));
    const startZ = tiamat.position.z;
    h.step(tiamat, 1.0, 0.04);
    expect(tiamat.position.z - startZ).toBeGreaterThan(7.5);

    tiamat.dismiss();
    expect(tiamat.deployed).toBe(false);
    expect(h.registeredTargets.size).toBe(0);
    tiamat.dispose();
  });

  it('grabs a nearby live humanoid, pins/carries them, and hurls them with lethal ragdoll impulse', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Wait out initial grab cooldown (1.5 s) before putting a single soldier right in front of TIAMAT
    h.step(tiamat, 1.6, 0.04);
    const victim = makeEnemy(10, 0, 3.2);
    const farTarget = makeEnemy(11, 0, 26);
    h.alive.push(victim, farTarget);

    // Step briefly -> TIAMAT snatches the close soldier into his claw
    h.step(tiamat, 0.2, 0.04);
    expect(tiamat.status.action).toBe('grab_hold');
    expect(victim.pinned).toBe(true);
    expect(victim.carried).toBe(true);
    expect(victim.position.y).toBeGreaterThan(0.5);

    // Step through throw release -> victim unpinned and launched with ally_tiamat_throw crush force
    h.step(tiamat, 0.7, 0.04);
    expect(victim.pinned).toBe(false);
    expect(victim.carried).toBe(false);
    const throwHit = h.appliedDamage.find(d => d.enemy === victim && d.info.source === 'ally_tiamat_throw');
    expect(throwHit).toBeDefined();
    expect(throwHit!.info.force).toBeGreaterThan(1500);

    tiamat.dispose();
  });

  it('ragdolls entire crowds and flips live enemy vehicles into airborne spinning wrecks on melee sweep', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);
    h.step(tiamat, 1.2, 0.04);

    // Put a live Humvee + squad of 4 soldiers right in front of TIAMAT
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

    // All 4 squad members hit by crowd-ragdolling melee sweep
    const meleeHits = h.appliedDamage.filter(d => d.info.source === 'ally_tiamat_melee');
    expect(meleeHits.length).toBeGreaterThanOrEqual(4);
    expect(meleeHits[0]!.info.force).toBeGreaterThan(1500);

    // Humvee destroyed and flipped high into the air!
    expect(humvee.alive).toBe(false);
    expect(h.tossedWrecks.length).toBeGreaterThanOrEqual(1);
    expect(h.tossedWrecks[0]!.y).toBeGreaterThan(10);

    tiamat.dispose();
  });

  it('fires twin simultaneous Red Eye-Beams from both eye sockets plus shoulder 105mm howitzer and 30mm arm vulcan', () => {
    const h = makeTiamatHarness();
    const tiamat = new TiamatAlly(h.ctx, h.materials);
    tiamat.deploy(new THREE.Vector3(0, 0, 0), 0);

    // Place enemies at 50 m so howitzer, 30mm vulcan, and twin eye-beams all engage
    const targetA = makeEnemy(31, 0, 50, { health: 5000 });
    const targetB = makeEnemy(32, 2, 52, { health: 5000 });
    h.alive.push(targetA, targetB);

    let sawTwinBeams = false;
    for (let i = 0; i < 160; i++) {
      h.ctx.time.elapsed += 0.04;
      tiamat.update(0.04);
      if (tiamat.status.action === 'eyebeam_fire' && activeRedBeamCount(h.ctx) >= 2) {
        sawTwinBeams = true;
      }
    }

    expect(sawTwinBeams).toBe(true);
    expect(h.sounds).toContain('howitzer_shot');
    expect(h.sounds).toContain('minigun_fire_loop');
    expect(h.sounds).toContain('lance_thunder');

    // Every TIAMAT explosion must deal zero self-damage to the player
    for (const b of h.blasts) {
      expect(b.selfDamage).toBe(0);
    }

    tiamat.dispose();
  });
});

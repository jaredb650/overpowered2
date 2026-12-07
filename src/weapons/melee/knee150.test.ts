/**
 * Flying knee 150 m/s, CCD/no-tunnelling against a 0.3 m thin wall, out-of-world flight safety,
 * Endless Humans (outpost rounds 1–10) lethality & bossHit protection, and 150 m/s trail ring spacing.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { HumanoidAnimator } from '../../characters/animation/HumanoidAnimator';
import { HumanoidBone as B, type GoreRegion } from '../../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../../core/contracts';
import type { EnemyId, EnemyInstance } from '../../core/gameplay';
import { CONTRACTS } from '../../contracts/data';
import { ACTIVE } from '../../contracts/select';
import type { Enemy } from '../../enemies/Enemy';
import { EnemyManager } from '../../enemies/EnemyManager';
import { kickThrowSpeed } from '../../enemies/damage';
import { composeOutpostWave } from '../../enemies/outpost/doctrine';
import { rollGrade } from '../../enemies/outpost/rank';
import type { FxCore } from '../../fx/core';
import { KNEE_TRAIL, kneeRingSpacing, KneeTrailPool } from '../../fx/recipes/kneeTrail';
import { createGoreSystem, type Gore } from '../../gore/index';
import type { Rag } from '../../gore/rag';
import { TestDummy } from '../../gore/testDummy';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';
import { bossHit } from '../data';
import { FLYING_KNEE, KICK_BASE_FORCE, KICK_RULES } from './kickData';
import { KickFlight, kneeImpactDamage, splatDamage } from './kickFlight';

const DT = 1 / 60;
const trooperArch = archetypeById('trooper');
const trooperRig = rigFor(trooperArch);

function makeSeededRng(seed = 1337): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fullCharacter(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  root.updateMatrixWorld(true);
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(),
    holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), strippedLimbs: new Map(),
    torsoTrauma: { energy: 0, at: 0, opened: false }, anim, hitFlash: vi.fn(),
    setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(),
  } as unknown as CharacterInstance;
}

describe('flying knee 150 m/s launch speed (standing and airborne)', () => {
  function stubDamageWorld() {
    const knocks: Array<{ velocity: THREE.Vector3; maxThrow: number | undefined }> = [];
    const ragdolls: Array<{ throw?: THREE.Vector3; maxThrow?: number }> = [];
    const flings: Array<{ velocity: THREE.Vector3; max: number }> = [];
    let downState: { landed: boolean; standing: boolean; groundY: number; hipsY: number } | null = null;
    const gore = {
      wound: vi.fn(() => false),
      headPellets: vi.fn(() => 1),
      stripLimb: vi.fn(() => true),
      sever: vi.fn(() => null),
      knockdown: vi.fn((_char: CharacterInstance, o: { velocity?: THREE.Vector3; maxThrow?: number }) => {
        knocks.push({ velocity: (o.velocity ?? new THREE.Vector3()).clone(), maxThrow: o.maxThrow });
        return true;
      }),
      downed: vi.fn(() => (downState ? { landed: downState.landed, standing: downState.standing, groundY: downState.groundY } : null)),
      centerOf: vi.fn((_char: CharacterInstance, out: THREE.Vector3) => {
        if (!downState) return false;
        out.set(0, downState.hipsY, -2);
        return true;
      }),
      fling: vi.fn((char: CharacterInstance, imp: THREE.Vector3, _keep = 0, max = 30) => {
        const mass = 75;
        const speed = Math.min(imp.length() / mass, max);
        flings.push({ velocity: imp.clone().normalize().multiplyScalar(speed), max });
        return true;
      }),
      aloft: vi.fn(),
      handedBack: vi.fn(() => null),
      rouse: vi.fn(),
      ragdoll: vi.fn((_char: CharacterInstance, o: { throw?: THREE.Vector3; maxThrow?: number }) => {
        ragdolls.push({ throw: o.throw?.clone(), maxThrow: o.maxThrow });
      }),
      collapse: vi.fn(),
      headshot: vi.fn(),
      gib: vi.fn(),
      slice: vi.fn(),
      vaporize: vi.fn(),
      owns: () => false,
      blowOut: vi.fn(),
    };
    const player = {
      position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0),
      velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
      grounded: false, alive: true, sliding: false, wallRunning: false, speed: 0,
    };
    const fx = new Proxy({}, { get: () => () => undefined }) as unknown as Ctx['fx'];
    const ctx = makeCtx({
      fx,
      gore: gore as unknown as Ctx['gore'],
      player: player as unknown as Ctx['player'],
      characters: { spawn: (id: EnemyId) => fullCharacter(id) } as unknown as Ctx['characters'],
      audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
    });
    (ctx as { progression: unknown }).progression = { isActive: () => false };
    const manager = new EnemyManager(ctx);
    return {
      manager, knocks, ragdolls, flings,
      setAirborne(e: Enemy, hipsY = 2.0) {
        e.downed = true;
        downState = { landed: false, standing: false, groundY: 0, hipsY };
      },
      clearAirborne() {
        downState = null;
      },
    };
  }

  it('launches a standing trooper at 150 ± 5 m/s (both lethal and surviving) and caps dash throws cleanly', () => {
    const baseSpeed = kickThrowSpeed('flyingKnee', KICK_BASE_FORCE.flyingKnee!);
    expect(baseSpeed).toBeGreaterThanOrEqual(145);
    expect(baseSpeed).toBeLessThanOrEqual(155);

    const dashSpeed = kickThrowSpeed('flyingKnee', KICK_BASE_FORCE.flyingKnee! * KICK_RULES.speedScale.max);
    expect(dashSpeed).toBeGreaterThanOrEqual(145);
    expect(dashSpeed).toBeLessThanOrEqual(155);

    // Lethal standing trooper -> ragdoll throw
    const w = stubDamageWorld();
    const dead = w.manager.spawn('trooper', new THREE.Vector3(0, 0, -2))!;
    w.manager.applyDamage(dead, {
      amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 1.1, -2),
      dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(), force: FLYING_KNEE.force,
      source: 'flyingKnee', region: 'chest', bone: B.chest,
    });
    expect(dead.alive).toBe(false);
    expect(w.ragdolls).toHaveLength(1);
    const deadSpeed = Math.min(w.ragdolls[0]!.throw!.length(), w.ragdolls[0]!.maxThrow!);
    expect(deadSpeed).toBeGreaterThanOrEqual(145);
    expect(deadSpeed).toBeLessThanOrEqual(155);

    // Surviving standing trooper (boosted HP) -> knockdown velocity clamped to throwCap
    const alive = w.manager.spawn('trooper', new THREE.Vector3(2, 0, -2))!;
    alive.health = alive.maxHealth = 1000;
    w.manager.applyDamage(alive, {
      amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(2, 1.1, -2),
      dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(), force: FLYING_KNEE.force * KICK_RULES.speedScale.max,
      source: 'flyingKnee', region: 'chest', bone: B.chest,
    });
    expect(alive.alive).toBe(true);
    expect(w.knocks).toHaveLength(1);
    expect(w.knocks[0]!.velocity.length()).toBeGreaterThanOrEqual(145);
    expect(w.knocks[0]!.velocity.length()).toBeLessThanOrEqual(155);
  });

  it('launches an airborne trooper at 150 ± 5 m/s (both lethal and surviving)', () => {
    const w = stubDamageWorld();

    // Surviving airborne trooper -> juggled() -> gore.fling
    const alive = w.manager.spawn('trooper', new THREE.Vector3(0, 1, -2))!;
    alive.health = alive.maxHealth = 1000;
    w.setAirborne(alive, 2.0);
    w.manager.applyDamage(alive, {
      amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 2.0, -2),
      dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(),
      force: FLYING_KNEE.force * KICK_RULES.juggle.airForce,
      source: 'flyingKnee', region: 'chest', bone: B.chest,
    });
    expect(w.flings).toHaveLength(1);
    expect(w.flings[0]!.velocity.length()).toBeGreaterThanOrEqual(145);
    expect(w.flings[0]!.velocity.length()).toBeLessThanOrEqual(155);

    // Lethal airborne trooper -> ragdoll -> kickThrowOf -> airThrow
    const dead = w.manager.spawn('trooper', new THREE.Vector3(2, 1, -2))!;
    w.setAirborne(dead, 2.0);
    w.manager.applyDamage(dead, {
      amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(2, 2.0, -2),
      dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(),
      force: FLYING_KNEE.force * KICK_RULES.juggle.airForce,
      source: 'flyingKnee', region: 'chest', bone: B.chest,
    });
    expect(dead.alive).toBe(false);
    expect(w.ragdolls).toHaveLength(1);
    const speed = Math.min(w.ragdolls[0]!.throw!.length(), w.ragdolls[0]!.maxThrow!);
    expect(speed).toBeGreaterThanOrEqual(145);
    expect(speed).toBeLessThanOrEqual(155);
  });
});

describe('real Rapier physics at 150 m/s: CCD prevents tunnelling through a 0.3 m thin wall and out-of-world flight never crashes', () => {
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const scene = new THREE.Scene();

  beforeAll(async () => {
    physics = await Physics.create();
    // Floor slab at y = 0, plus a thin 0.3 m wall spanning z in [-10.3, -10.0] (half-extents 12 x 6 x 0.15).
    physics.addStaticBox(new THREE.Vector3(0, -0.5, -10), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.addStaticBox(new THREE.Vector3(0, 6, -10.15), new THREE.Vector3(12, 6, 0.15), null, 'concrete');
    ctx = makeCtx({
      physics,
      render: { scene, decals: { add: vi.fn(), big: vi.fn(), run: vi.fn() } } as unknown as Ctx['render'],
    });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.flushQueries();
    ctx.gore = gore;
  });

  function spawnDummy(x: number, z: number): TestDummy {
    const c = new TestDummy(trooperRig);
    c.root.position.set(x, 0, z);
    scene.add(c.root);
    const anim = new HumanoidAnimator(c.bones, trooperRig, trooperArch, c.root, c.severed, b => (c as unknown as { hidden: Uint8Array }).hidden[b] === 1);
    (c as { anim: unknown }).anim = anim;
    for (let i = 0; i < 10; i++) {
      anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(DT, 0);
    }
    c.root.updateMatrixWorld(true);
    return c;
  }

  const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;

  it('lethal ragdoll launched at 150 m/s has CCD enabled on all parts, never tunnels through a 0.3 m wall, and triggers wall splat', () => {
    const dummy = spawnDummy(0, -2);
    const throwVel = new THREE.Vector3(0, 6.3, -149.8);
    gore.ragdoll(dummy, {
      velocity: new THREE.Vector3(),
      throw: throwVel,
      maxThrow: FLYING_KNEE.throwCap,
    });
    const rag = ragOf(dummy);
    expect(rag.parts.length).toBeGreaterThan(5);
    for (const part of rag.parts) {
      expect(part.body.isCcdEnabled()).toBe(true);
    }

    const flight = new KickFlight(ctx);
    const stubEnemy = {
      uid: 101, alive: false, isBoss: false, center: new THREE.Vector3(0, 1, -2), char: dummy,
    } as unknown as EnemyInstance;
    flight.watch(stubEnemy, 'flyingKnee');

    const WallBackZ = -10.3;
    let minZ = Infinity;
    for (let f = 0; f < 30; f++) {
      ctx.time.tick(DT);
      physics.step(ctx.time.dt);
      gore.update();
      flight.tick(ctx.time.dt);
      for (const part of rag.parts) {
        const tz = part.body.translation().z;
        expect(Number.isFinite(tz)).toBe(true);
        if (tz < minZ) minZ = tz;
      }
    }
    // Every single ragdoll part stayed on the near side of the 0.3 m wall (none passed through z < -10.3).
    expect(minZ).toBeGreaterThanOrEqual(WallBackZ);
    // Wall splat fired!
    expect(flight.stats.splats + flight.stats.corpseSplats).toBeGreaterThanOrEqual(1);
    gore.clear();
  });

  it('surviving knockdown launched at 150 m/s has CCD enabled on all parts via Rag.create() and never tunnels through a 0.3 m wall', () => {
    const dummy = spawnDummy(2, -2);
    const launch = new THREE.Vector3(0, 6.3, -149.8);
    const ok = gore.knockdown(dummy, {
      velocity: launch,
      maxThrow: FLYING_KNEE.throwCap,
      topple: new THREE.Vector3(0, 0, -3.3),
      lie: 1.5,
      hurt: 0.9,
    });
    expect(ok).toBe(true);
    const rag = ragOf(dummy);
    for (const part of rag.parts) {
      expect(part.body.isCcdEnabled()).toBe(true);
    }

    const WallBackZ = -10.3;
    let minZ = Infinity;
    for (let f = 0; f < 30; f++) {
      ctx.time.tick(DT);
      physics.step(ctx.time.dt);
      gore.update();
      for (const part of rag.parts) {
        const tz = part.body.translation().z;
        expect(Number.isFinite(tz)).toBe(true);
        if (tz < minZ) minZ = tz;
      }
    }
    expect(minZ).toBeGreaterThanOrEqual(WallBackZ);
    gore.clear();
  });

  it('flying out of the world at 150 m/s with no walls causes zero crashes, NaNs, or errors', () => {
    const dummy = spawnDummy(0, 2);
    // Launch along +Z (open direction with no wall, flies off the floor slab edge at z = 30 and falls into the void).
    gore.ragdoll(dummy, {
      velocity: new THREE.Vector3(),
      throw: new THREE.Vector3(0, 6.3, 149.8),
      maxThrow: FLYING_KNEE.throwCap,
    });
    const rag = ragOf(dummy);
    let maxZ = -Infinity;
    let minY = Infinity;
    for (let f = 0; f < 360; f++) {
      ctx.time.tick(DT);
      physics.step(ctx.time.dt);
      gore.update();
      const c = new THREE.Vector3();
      if (gore.centerOf(dummy, c)) {
        expect(Number.isFinite(c.x)).toBe(true);
        expect(Number.isFinite(c.y)).toBe(true);
        expect(Number.isFinite(c.z)).toBe(true);
        if (c.z > maxZ) maxZ = c.z;
        if (c.y < minY) minY = c.y;
      }
    }
    expect(maxZ).toBeGreaterThan(200);
    expect(minY).toBeLessThan(-50);
    expect(rag.parts.every(p => Number.isFinite(p.body.translation().y))).toBe(true);
    gore.clear();
  });
});

describe('Endless Humans (outpost rounds 1–10) lethality, bossHit protection, and lethal wall splat', () => {
  function withOutpostWorld<T>(fn: (w: { ctx: Ctx; manager: EnemyManager }) => T): T {
    const prevDef = ACTIVE.def;
    ACTIVE.def = CONTRACTS.find((c) => c.id === 'outpost')!;
    try {
      const fx = new Proxy({} as Record<string, unknown>, {
        get: (t, k) => (typeof k === 'string' && k in t ? t[k] : () => undefined),
      }) as unknown as Ctx['fx'];
      const gore = {
        wound: vi.fn(() => false),
        headPellets: vi.fn(() => 1),
        stripLimb: vi.fn(() => true),
        sever: vi.fn(() => null),
        knockdown: vi.fn(() => true),
        downed: vi.fn(() => null),
        setStrength: vi.fn(),
        centerOf: vi.fn((_c: CharacterInstance, out: THREE.Vector3) => {
          out.set(0, 1, -2);
          return true;
        }),
        handedBack: vi.fn(() => null),
        rouse: vi.fn(),
        ragdoll: vi.fn(),
        collapse: vi.fn(),
        headshot: vi.fn(),
        gib: vi.fn(),
        slice: vi.fn(),
        vaporize: vi.fn(),
        owns: () => false,
        blowOut: vi.fn(),
        surfaceBlood: { add: vi.fn() },
      };
      const player = {
        position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0),
        velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
        grounded: false, alive: true, sliding: false, wallRunning: false, speed: 0,
      };
      const ctx = makeCtx({
        fx,
        gore: gore as unknown as Ctx['gore'],
        player: player as unknown as Ctx['player'],
        characters: { spawn: (id: EnemyId) => fullCharacter(id) } as unknown as Ctx['characters'],
        audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
        hud: { floatText: vi.fn() } as unknown as Ctx['hud'],
        combat: { explode: vi.fn() } as unknown as Ctx['combat'],
        render: {
          scene: new THREE.Scene(),
          decals: { add: vi.fn(), big: vi.fn(), run: vi.fn() },
          materials: { patch: <M>(m: M) => m },
        } as unknown as Ctx['render'],
      });
      (ctx as { progression: unknown }).progression = { isActive: () => false };
      const manager = new EnemyManager(ctx);
      expect(manager.outpost).not.toBeNull();
      return fn({ ctx, manager });
    } finally {
      ACTIVE.def = prevDef;
    }
  }

  it('over the Endless Humans R1–10 HP+armour table: knee alone kills 45–55%, knee + first hard impact kills 85–93%, ~7–15% survive both', () => {
    withOutpostWorld(({ manager }) => {
      let total = 0;
      let kneeKilled = 0;
      let comboKilled = 0;
      const byType = new Map<EnemyId, { total: number; kneeKilled: number; comboKilled: number; minHp: number; maxHp: number; plateHpMax: number; launchSpeed: number }>();
      const outpost = manager.outpost!;
      const spawnAt = new THREE.Vector3(0, 0, -2);

      // Evaluate 10 seeded R1–10 campaigns (~1,700 non-boss spawns) through the real EnemyManager + Outpost + armour + wounds pipeline.
      for (let seed = 1; seed <= 10; seed++) {
        const rng = makeSeededRng(20261200 + seed);
        for (let wave = 1; wave <= 10; wave++) {
          manager.setWave(wave);
          const squads = composeOutpostWave(wave, rng);
          for (const squad of squads) {
            outpost.gradeRoll = () => rollGrade(wave, rng);
            outpost.formSquad(squad.length, spawnAt);
            for (const id of squad) {
              if (id === 'juggernaut') continue;
              const e = manager.spawn(id, spawnAt)!;
              const plateHp = e.plates.reduce((sum, p) => sum + p.hp, 0);
              // Clean flying knee to the chest (flanking a riot trooper or post-stance-break so we test HP+armour lethality).
              if (e.shield) e.shield = false;

              // Exact launch speed `spartaKick` gives this enemy's mass (damage.ts).
              const weight = Math.min(1, Math.max(0.42, 1 - (e.def.mass ?? 0) * 0.55)) * 1.4;
              const launchSpeed = Math.min(FLYING_KNEE.throwCap, Math.hypot(FLYING_KNEE.throw.away * weight, FLYING_KNEE.throw.up * weight));

              const kneeRes = manager.applyDamage(e, {
                amount: FLYING_KNEE.damage,
                type: 'melee',
                point: new THREE.Vector3(0, 1.15, -2),
                dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(),
                force: FLYING_KNEE.force,
                source: 'flyingKnee',
                region: 'chest',
                bone: B.chest,
              });
              const diedToKnee = kneeRes.killed || !e.alive;
              let diedToCombo = diedToKnee;

              if (!diedToKnee && e.alive) {
                // First hard contact of his flight (wall splat, ground slam, prop, or vehicle) at ~95% launch speed.
                const impactSpeed = launchSpeed * 0.95;
                const impRes = manager.applyDamage(e, {
                  amount: kneeImpactDamage(impactSpeed, e),
                  type: 'crush',
                  point: new THREE.Vector3(0, 1.0, -20),
                  dir: new THREE.Vector3(0, 0, -1),
                  force: Math.max(1, Math.round(impactSpeed * 10)),
                  source: 'wallSplat',
                  region: 'chest',
                  bone: B.chest,
                  pierces: true,
                });
                diedToCombo = impRes.killed || !e.alive;
              }

              total++;
              if (diedToKnee) kneeKilled++;
              if (diedToCombo) comboKilled++;
              const rec = byType.get(id) ?? { total: 0, kneeKilled: 0, comboKilled: 0, minHp: Infinity, maxHp: 0, plateHpMax: 0, launchSpeed };
              rec.total++;
              if (diedToKnee) rec.kneeKilled++;
              if (diedToCombo) rec.comboKilled++;
              rec.minHp = Math.min(rec.minHp, e.maxHealth);
              rec.maxHp = Math.max(rec.maxHp, e.maxHealth);
              rec.plateHpMax = Math.max(rec.plateHpMax, plateHp);
              byType.set(id, rec);
            }
          }
          (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).alive.length = 0;
          (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).dying.length = 0;
        }
      }

      const kneeRate = kneeKilled / total;
      const comboRate = comboKilled / total;
      const surviveRate = 1 - comboRate;
      expect(total).toBeGreaterThan(1000);
      // Owner spec: knee alone ~50% (45–55%), knee + first hard impact ~90% (85–93%), small chance (~7–15%) survive both.
      expect(kneeRate).toBeGreaterThanOrEqual(0.45);
      expect(kneeRate).toBeLessThanOrEqual(0.55);
      expect(comboRate).toBeGreaterThanOrEqual(0.85);
      expect(comboRate).toBeLessThanOrEqual(0.93);
      expect(surviveRate).toBeGreaterThanOrEqual(0.07);
      expect(surviveRate).toBeLessThanOrEqual(0.15);
      // Every trooper, gunner, sniper, rocketeer, and clean-hit riot dies to knee + first hard impact; full-health Brutes barely survive.
      for (const id of ['trooper', 'gunner', 'sniper', 'rocketeer', 'riot'] as EnemyId[]) {
        const rec = byType.get(id);
        if (rec) expect(rec.comboKilled, id).toBe(rec.total);
      }
      expect(byType.get('brute')!.kneeKilled).toBe(0);
    });
  });

  it('Brutes at rounds 1, 5, and 10: full-health Brute barely survives knee + impact (5–15% HP left), while an 80%-health Brute dies', () => {
    withOutpostWorld(({ manager }) => {
      const rounds = [1, 5, 10] as const;
      const grades = ['regular', 'veteran', 'elite'] as const;
      const spawnAt = new THREE.Vector3(0, 0, -2);
      const kneeDir = new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize();
      const bruteWeight = Math.min(1, Math.max(0.42, 1 - 0.8 * 0.55)) * 1.4;
      const bruteLaunchSpeed = Math.min(
        FLYING_KNEE.throwCap,
        Math.hypot(FLYING_KNEE.throw.away * bruteWeight, FLYING_KNEE.throw.up * bruteWeight),
      );
      expect(bruteLaunchSpeed).toBeGreaterThan(75);

      for (const wave of rounds) {
        manager.setWave(wave);
        for (const grade of grades) {
          manager.outpost!.gradeRoll = () => grade;

          // 1) Full-health Brute (with all 6 plates intact): knee + first hard impact leaves 5–15% HP (alive, barely).
          const full = manager.spawn('brute', spawnAt)!;
          expect(full.plates.length).toBe(6);
          const fullMax = full.maxHealth;
          const kneeRes = manager.applyDamage(full, {
            amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 1.35, -2),
            dir: kneeDir, force: FLYING_KNEE.force, source: 'flyingKnee', region: 'chest', bone: B.chest,
          });
          expect(kneeRes.killed, `R${wave} ${grade} full knee`).toBe(false);
          expect(full.alive, `R${wave} ${grade} full knee alive`).toBe(true);
          const impRes = manager.applyDamage(full, {
            amount: kneeImpactDamage(bruteLaunchSpeed * 0.95, full),
            type: 'crush', point: new THREE.Vector3(0, 1.1, -18), dir: new THREE.Vector3(0, 0, -1),
            force: Math.round(bruteLaunchSpeed * 9.5), source: 'wallSplat', region: 'chest', bone: B.chest, pierces: true,
          });
          expect(impRes.killed, `R${wave} ${grade} full impact`).toBe(false);
          expect(full.alive, `R${wave} ${grade} full impact alive`).toBe(true);
          const leftFrac = full.health / fullMax;
          expect(leftFrac, `R${wave} ${grade} leftFrac=${leftFrac.toFixed(3)}`).toBeGreaterThanOrEqual(0.05);
          expect(leftFrac, `R${wave} ${grade} leftFrac=${leftFrac.toFixed(3)}`).toBeLessThanOrEqual(0.15);

          // 2) Damaged Brute at 80% HP (e.g. slashed twice or chipped): dies from flying knee + first hard impact.
          const hurt = manager.spawn('brute', spawnAt)!;
          hurt.health = hurt.maxHealth * 0.80;
          manager.applyDamage(hurt, {
            amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 1.35, -2),
            dir: kneeDir, force: FLYING_KNEE.force, source: 'flyingKnee', region: 'chest', bone: B.chest,
          });
          expect(hurt.alive, `R${wave} ${grade} 80% survives knee alone`).toBe(true);
          const hurtImp = manager.applyDamage(hurt, {
            amount: kneeImpactDamage(bruteLaunchSpeed * 0.95, hurt),
            type: 'crush', point: new THREE.Vector3(0, 1.1, -18), dir: new THREE.Vector3(0, 0, -1),
            force: Math.round(bruteLaunchSpeed * 9.5), source: 'wallSplat', region: 'chest', bone: B.chest, pierces: true,
          });
          expect(hurtImp.killed || !hurt.alive, `R${wave} ${grade} 80% dies on impact`).toBe(true);
        }
        (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).alive.length = 0;
        (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).dying.length = 0;
      }
    });
  });

  it('bosses go through bossHit() and are NOT instakilled by a flying knee or high-speed first hard impact', () => {
    withOutpostWorld(({ manager }) => {
      manager.setWave(10);
      const boss = manager.spawn('juggernaut', new THREE.Vector3(0, 0, -2))!;
      expect(boss.isBoss).toBe(true);
      const startHp = boss.health;

      // Flying knee through bossHit (as Combat.strike does)
      const kneeAmount = bossHit(boss.isBoss, FLYING_KNEE.damage);
      const res = manager.applyDamage(boss, {
        amount: kneeAmount,
        type: 'melee',
        point: new THREE.Vector3(0, 1.2, -2),
        dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(),
        force: FLYING_KNEE.force,
        source: 'flyingKnee',
        region: 'chest',
        bone: B.chest,
      });
      expect(res.killed).toBe(false);
      expect(boss.alive).toBe(true);
      expect(boss.health).toBeGreaterThan(startHp * 0.8);

      // High-speed impact (150 m/s) -> kneeImpactDamage is speed-scaled & bossHit-filtered, never instakills.
      expect(kneeImpactDamage(150)).toBeGreaterThan(200);
      expect(kneeImpactDamage(150)).toBeLessThanOrEqual(FLYING_KNEE.impactDamageMax);
      expect(splatDamage(40)).toBe(KICK_RULES.splat.damageMax);
      const bossSplat = bossHit(boss.isBoss, kneeImpactDamage(150, boss));
      const splatRes = manager.applyDamage(boss, {
        amount: bossSplat,
        type: 'crush',
        point: new THREE.Vector3(0, 1.2, -5),
        dir: new THREE.Vector3(0, 0, -1),
        force: 1500,
        source: 'wallSplat',
        region: 'chest',
        bone: B.chest,
      });
      expect(splatRes.killed).toBe(false);
      expect(boss.alive).toBe(true);
    });
  });

  it('first hard contact on ground, prop, vehicle, or wall deals speed-scaled kneeImpactDamage ONCE and stops the trail', () => {
    withOutpostWorld(({ ctx, manager }) => {
      manager.setWave(10);
      manager.outpost!.gradeRoll = () => 'elite';
      // Late-round Elite Trooper (~167 HP): survives the 150 HP knee with ~17 HP left, then dies on first hard ground slam.
      const trooper = manager.spawn('trooper', new THREE.Vector3(0, 0, -2))!;
      expect(trooper.maxHealth).toBeGreaterThan(160);
      manager.applyDamage(trooper, {
        amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 1.15, -2),
        dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(), force: FLYING_KNEE.force,
        source: 'flyingKnee', region: 'chest', bone: B.chest,
      });
      expect(trooper.alive).toBe(true);
      expect(trooper.health).toBeGreaterThan(10);

      const trailStopped = vi.fn();
      ctx.fx.kneeTrailStop = trailStopped;
      const pos = new THREE.Vector3(0, 1.8, -2);
      ctx.gore.centerOf = ((_c: CharacterInstance, out: THREE.Vector3) => {
        out.copy(pos);
        return true;
      }) as Ctx['gore']['centerOf'];
      // Open flat ground at y = 0 (no walls anywhere!): body descends onto concrete at 140 m/s.
      ctx.physics = {
        raycastInto: (o: THREE.Vector3, dir: THREE.Vector3, max: number, _m: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number; surface: string }) => {
          if (dir.y >= -1e-4) return false;
          const t = (0 - o.y) / dir.y;
          if (t < 0 || t > max) return false;
          out.point.copy(o).addScaledVector(dir, t);
          out.normal.set(0, 1, 0);
          out.distance = t;
          out.surface = 'concrete';
          return true;
        },
      } as unknown as Ctx['physics'];
      (ctx as { enemies: unknown }).enemies = manager;

      const flight = new KickFlight(ctx);
      flight.watch(trooper, 'flyingKnee');
      for (let f = 0; f < 15 && trooper.alive; f++) {
        pos.z -= 140 * DT;
        pos.y = Math.max(0.25, pos.y - 12 * DT);
        flight.tick(DT);
      }
      expect(trooper.alive).toBe(false);
      expect(flight.stats.splats).toBe(1);
      expect(trailStopped).toHaveBeenCalledWith(trooper.char);

      // A full-health R10 Elite Brute (~620 HP) hitting a vehicle/prop box at 84 m/s takes relative impact damage ONCE and barely survives (5–15% HP)!
      const brute = manager.spawn('brute', new THREE.Vector3(0, 0, -2))!;
      expect(brute.maxHealth).toBeGreaterThan(600);
      manager.applyDamage(brute, {
        amount: FLYING_KNEE.damage, type: 'melee', point: new THREE.Vector3(0, 1.15, -2),
        dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(), force: FLYING_KNEE.force,
        source: 'flyingKnee', region: 'chest', bone: B.chest,
      });
      const hpAfterKnee = brute.health;
      expect(brute.alive).toBe(true);
      expect(hpAfterKnee / brute.maxHealth).toBeCloseTo(0.55, 2);

      // Stub metal vehicle/prop box face at z = -15.
      pos.set(0, 1.0, -2);
      ctx.physics = {
        raycastInto: (o: THREE.Vector3, dir: THREE.Vector3, max: number, _m: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number; surface: string }) => {
          if (dir.z >= -1e-4) return false;
          const t = (-15 - o.z) / dir.z;
          if (t < 0 || t > max) return false;
          out.point.copy(o).addScaledVector(dir, t);
          out.normal.set(0, 0, 1);
          out.distance = t;
          out.surface = 'metal';
          return true;
        },
      } as unknown as Ctx['physics'];
      flight.watch(brute, 'flyingKnee');
      for (let f = 0; f < 15; f++) {
        pos.z -= 84 * DT;
        flight.tick(DT);
      }
      expect(brute.alive).toBe(true);
      // Took relative impact damage (~45% maxHealth) exactly once, leaving ~10% HP (5–15% sliver).
      const leftFrac = brute.health / brute.maxHealth;
      expect(leftFrac).toBeGreaterThanOrEqual(0.05);
      expect(leftFrac).toBeLessThanOrEqual(0.15);
      expect(flight.stats.splats).toBe(2);
    });
  });
});

describe('flying-knee trail tuning at 150 m/s (scoutLong bolt + torn wake + shimmer + rings + smoke)', () => {
  it('emits body-riding scoutLong bolts, chained torn air wake, shimmer tubes, 5 spread sonic rings, and ~3 wisps/m smoke', () => {
    const bolts: Array<{ from: THREE.Vector3; to: THREE.Vector3; width: number }> = [];
    const vapors: Array<{ from: THREE.Vector3; to: THREE.Vector3; width: number; sOffset: number }> = [];
    const tubes: Array<{ radius: number; open: number }> = [];
    const waves: Array<{ z: number; at: number }> = [];
    const smokes: Array<{ z: number }> = [];
    const pos = new THREE.Vector3(0, 1.0, 0);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(15, 2, -40);
    camera.updateMatrixWorld(true);
    const time = { dt: DT, realDt: DT, elapsed: 0, playerElapsed: 0, scale: 1, slowmo: 1, paused: false, frame: 0 };

    const core = {
      ctx: {
        time,
        gore: { centerOf: (_c: CharacterInstance, out: THREE.Vector3) => { out.copy(pos); return true; } },
        render: { camera },
      },
      get now() { return time.elapsed; },
      get birth() { return time.elapsed - DT; },
      lines: {
        bolt: (from: THREE.Vector3, to: THREE.Vector3, _c: unknown, width: number) => {
          bolts.push({ from: from.clone(), to: to.clone(), width });
        },
      },
      vapor: {
        add: (from: THREE.Vector3, to: THREE.Vector3, _b: number, _s: number, _l: number, _c: unknown, _a: number, width: number, _w: number, _h: unknown, _seed: number, sOffset = 0) => {
          vapors.push({ from: from.clone(), to: to.clone(), width, sOffset });
        },
      },
      waves: {
        add: (_x: number, _y: number, z: number) => { waves.push({ z, at: time.elapsed }); },
      },
      shimmer: {
        tube: (_fx: number, _fy: number, _fz: number, _tx: number, _ty: number, _tz: number, radius: number, _b: number, _s: number, _l: number, _str: number, open = 0) => {
          tubes.push({ radius, open });
        },
        hoop: vi.fn(),
      },
      smoke: {
        begin() { return this; },
        add: (_x: number, _y: number, z: number) => { smokes.push({ z }); },
      },
    } as unknown as FxCore;

    const pool = new KneeTrailPool(core);
    const body = { id: 1, root: new THREE.Group(), severed: new Set() } as unknown as CharacterInstance;
    pool.start(body);

    // Fly along a curved gravity arc at 150 m/s for 0.8 s (~120 m).
    let vy = 6.3;
    for (let i = 0; i < 48; i++) {
      pos.z -= 150 * DT;
      vy -= 9.8 * DT;
      pos.y += vy * DT;
      time.elapsed += DT;
      time.frame++;
      pool.update();
    }

    // Body-riding scoutLong bolts + hot nose emitted every frame, widths scaled to ~0.3–0.5 m body.
    expect(bolts.length).toBeGreaterThanOrEqual(90);
    expect(KNEE_TRAIL.boltWidth * 2).toBeGreaterThanOrEqual(0.28);
    expect(KNEE_TRAIL.noseWidth * 2).toBeLessThanOrEqual(0.52);
    // Torn air wake & air-bending shimmer tubes emitted seamlessly along the curved path.
    expect(vapors.length).toBeGreaterThan(30);
    expect(tubes.length).toBe(vapors.length);
    expect(tubes[0]!.open).toBe(0);
    expect(tubes[1]!.open).toBe(1);
    expect(vapors[vapors.length - 1]!.sOffset).toBeGreaterThan(100);

    // Ring spacing scales with speed (~16.5 m at 150 m/s) -> 5 rings spread over ~66 m and ~0.44 s.
    expect(kneeRingSpacing(150)).toBeCloseTo(16.5, 2);
    expect(waves).toHaveLength(KNEE_TRAIL.ringMax);
    const first = waves[0]!;
    const last = waves[waves.length - 1]!;
    const distSpan = Math.abs(last.z - first.z);
    const timeSpan = last.at - first.at;
    expect(distSpan).toBeGreaterThan(55);
    expect(timeSpan).toBeGreaterThan(0.35);
    for (let i = 1; i < waves.length; i++) {
      const gap = Math.abs(waves[i]!.z - waves[i - 1]!.z);
      expect(gap).toBeGreaterThan(14);
      expect(gap).toBeLessThan(19);
    }

    // Continuous visible wake length over vaporLinger (~0.72 s at 150 m/s -> ~100 m visible).
    const st = pool.stats();
    expect(st.visibleLength).toBeGreaterThan(95);

    // Smoke density preserved at ~3 wisps/m over 120 m (~340-360 wisps).
    expect(smokes.length).toBeGreaterThan(320);
    expect(smokes.length).toBeLessThan(380);
  });
});

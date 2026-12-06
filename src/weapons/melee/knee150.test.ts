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
import { atLeastRegular, RANKS, rollGrade } from '../../enemies/outpost/rank';
import type { FxCore } from '../../fx/core';
import { KNEE_TRAIL, kneeRingSpacing, KneeTrailPool } from '../../fx/recipes/kneeTrail';
import { createGoreSystem, type Gore } from '../../gore/index';
import type { Rag } from '../../gore/rag';
import { TestDummy } from '../../gore/testDummy';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';
import { bossHit } from '../data';
import { FLYING_KNEE, KICK_BASE_FORCE, KICK_RULES } from './kickData';
import { KickFlight, splatDamage } from './kickFlight';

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
      const fx = new Proxy({}, { get: () => () => undefined }) as unknown as Ctx['fx'];
      const gore = {
        wound: vi.fn(() => false),
        headPellets: vi.fn(() => 1),
        stripLimb: vi.fn(() => true),
        sever: vi.fn(() => null),
        knockdown: vi.fn(() => true),
        downed: vi.fn(() => null),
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

  it('a clean standing-speed flying knee kills >= 90% of non-boss Endless Humans across rounds 1–10 (including armour & wounds)', () => {
    withOutpostWorld(({ manager }) => {
      const rng = makeSeededRng(20261206);
      let total = 0;
      let killed = 0;
      const byType = new Map<EnemyId, { total: number; killed: number; maxHp: number }>();
      const trained = new Set<EnemyId>(['brute', 'rocketeer', 'sniper', 'warden']);

      for (let wave = 1; wave <= 10; wave++) {
        manager.setWave(wave);
        const squads = composeOutpostWave(wave, rng);
        for (const squad of squads) {
          const grade = rollGrade(wave, rng);
          for (const id of squad) {
            if (id === 'juggernaut') continue;
            const e = manager.spawn(id, new THREE.Vector3(0, 0, -2))!;
            const rank = trained.has(id) ? atLeastRegular(grade) : grade;
            const tough = RANKS[rank].toughness;
            e.maxHealth *= tough;
            e.health = e.maxHealth;
            // Clean flying knee to the chest (flanking a riot trooper or after stance break so we test HP/armour lethality).
            if (e.shield) e.shield = false;
            const res = manager.applyDamage(e, {
              amount: FLYING_KNEE.damage,
              type: 'melee',
              point: new THREE.Vector3(0, 1.15, -2),
              dir: new THREE.Vector3(0, FLYING_KNEE.lift, -1).normalize(),
              force: FLYING_KNEE.force,
              source: 'flyingKnee',
              region: 'chest',
              bone: B.chest,
            });
            total++;
            if (res.killed) killed++;
            const rec = byType.get(id) ?? { total: 0, killed: 0, maxHp: 0 };
            rec.total++;
            if (res.killed) rec.killed++;
            rec.maxHp = Math.max(rec.maxHp, e.maxHealth);
            byType.set(id, rec);
          }
        }
        (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).alive.length = 0;
        (manager as unknown as { alive: Enemy[]; dying: Enemy[] }).dying.length = 0;
      }

      const killRate = killed / total;
      expect(total).toBeGreaterThan(100);
      expect(killRate).toBeGreaterThanOrEqual(0.9);
      // Every trooper, gunner, sniper, rocketeer, warden, and clean-hit riot across R1-10 dies outright.
      for (const id of ['trooper', 'gunner', 'sniper', 'rocketeer', 'warden', 'riot'] as EnemyId[]) {
        const rec = byType.get(id);
        if (rec) expect(rec.killed, id).toBe(rec.total);
      }
    });
  });

  it('bosses go through bossHit() and are NOT instakilled by a flying knee or high-speed wall splat', () => {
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

      // High-speed wall splat (150 m/s) -> splatDamage returns 9999 -> bossHit clamps to 900 -> boss filter caps per hit!
      expect(splatDamage(150)).toBe(FLYING_KNEE.splatLethalDamage);
      const bossSplat = bossHit(boss.isBoss, splatDamage(150));
      expect(bossSplat).toBeLessThan(1000);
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

  it('a flying-knee wall splat at 150 m/s always kills a surviving non-boss (even a max-round Elite Brute)', () => {
    withOutpostWorld(({ ctx, manager }) => {
      manager.setWave(10);
      const brute = manager.spawn('brute', new THREE.Vector3(0, 0, -2))!;
      brute.maxHealth *= RANKS.elite.toughness;
      brute.health = brute.maxHealth;
      expect(brute.health).toBeGreaterThan(600);

      // Stub wall at z = -15 (13 m downrange — past normal kick's 6 m maxFlown, inside flyingKnee's 150 m splatMaxFlown).
      const pos = new THREE.Vector3(0, 1.0, -2);
      ctx.gore.centerOf = ((_c: CharacterInstance, out: THREE.Vector3) => {
        out.copy(pos);
        return true;
      }) as Ctx['gore']['centerOf'];
      ctx.physics = {
        raycastInto: (o: THREE.Vector3, dir: THREE.Vector3, max: number, _m: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number; surface: string }) => {
          if (dir.z >= -1e-4) return false;
          const t = (-15 - o.z) / dir.z;
          if (t < 0 || t > max) return false;
          out.point.copy(o).addScaledVector(dir, t);
          out.normal.set(0, 0, 1);
          out.distance = t;
          out.surface = 'concrete';
          return true;
        },
      } as unknown as Ctx['physics'];
      (ctx as { enemies: unknown }).enemies = manager;

      const flight = new KickFlight(ctx);
      flight.watch(brute, 'flyingKnee');
      for (let f = 0; f < 10 && brute.alive; f++) {
        pos.z -= 150 * DT;
        flight.tick(DT);
      }
      expect(brute.alive).toBe(false);
      expect(flight.stats.splats).toBe(1);
    });
  });
});

describe('flying-knee trail tuning at 150 m/s', () => {
  it('spreads the max 5 sonic rings across the flight instead of firing all 5 in the first 0.1 s, with continuous contrail and ~3 wisps/m smoke', () => {
    const waves: Array<{ z: number; at: number }> = [];
    const smokes: Array<{ z: number }> = [];
    let lastDrawCount = 0;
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
      vaporHose: { draw: (_c: Float32Array, count: number) => { lastDrawCount = count; }, clear: vi.fn() },
      waves: {
        add: (_x: number, _y: number, z: number) => { waves.push({ z, at: time.elapsed }); },
      },
      shimmer: { hoop: vi.fn() },
      smoke: {
        begin() { return this; },
        add: (_x: number, _y: number, z: number) => { smokes.push({ z }); },
      },
    } as unknown as FxCore;

    const pool = new KneeTrailPool(core);
    const body = { id: 1, root: new THREE.Group(), severed: new Set() } as unknown as CharacterInstance;
    pool.start(body);

    // Fly at 150 m/s for 0.8 s (120 m).
    for (let i = 0; i < 48; i++) {
      pos.z -= 150 * DT;
      time.elapsed += DT;
      time.frame++;
      pool.update();
    }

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

    // Continuous contrail with zero tail clipping over 0.8 s (< 0.85 s vaporLife -> full ~120 m visible).
    const st = pool.stats();
    expect(st.visibleLength).toBeGreaterThan(105);
    expect(lastDrawCount).toBeLessThan(KNEE_TRAIL.pointsPerSlot);

    // Smoke density preserved at ~3 wisps/m over 120 m (~340-360 wisps).
    expect(smokes.length).toBeGreaterThan(320);
    expect(smokes.length).toBeLessThan(380);
  });
});

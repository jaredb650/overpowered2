import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../characters/archetypes';
import { HumanoidBone as B, type GoreRegion } from '../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, SeveredLimb } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { EnemyManager } from '../../enemies/EnemyManager';
import { newFacts, type HitFacts } from '../../enemies/damage';
import { KickKills } from '../../enemies/kickKills';
import { makeCtx } from '../../sandbox/harness';
import type { FxCore } from '../core';
import { KNEE_TRAIL, KneeTrailPool } from './kneeTrail';

function fakeChar(id = 1): CharacterInstance {
  const root = new THREE.Group();
  root.position.set(0, 0, 0);
  return {
    id,
    root,
    severed: new Set(),
  } as unknown as CharacterInstance;
}

interface Harness {
  pool: KneeTrailPool;
  setPos(char: CharacterInstance, x: number, y: number, z: number): void;
  removeBody(char: CharacterInstance): void;
  step(dt: number, scale?: number, realDt?: number): void;
  bolts: Array<{ from: THREE.Vector3; to: THREE.Vector3; width: number; birth: number; speed: number; length: number; core: number; life?: number }>;
  vapors: Array<{ from: THREE.Vector3; to: THREE.Vector3; birth: number; speed: number; linger: number; width: number; wander: number; alpha: number; sOffset: number }>;
  tubes: Array<{ fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; radius: number; linger: number; strength: number; open: number }>;
  waves: Array<{ x: number; y: number; z: number; alpha: number; radius: number; whiten: number }>;
  hoops: Array<{ x: number; y: number; z: number; radius: number }>;
  smokes: Array<{ x: number; y: number; z: number; alpha: number; life: number; s0: number; s1: number }>;
  clearCalls: () => void;
}

function makeHarness(): Harness {
  const positions = new Map<CharacterInstance, THREE.Vector3>();
  const bolts: Harness['bolts'] = [];
  const vapors: Harness['vapors'] = [];
  const tubes: Harness['tubes'] = [];
  const waves: Harness['waves'] = [];
  const hoops: Harness['hoops'] = [];
  const smokes: Harness['smokes'] = [];
  let curSmoke = { alpha: 0, life: 0, s0: 0, s1: 0 };

  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.65, 8);
  camera.updateMatrixWorld(true);

  const time = {
    dt: 1 / 60,
    realDt: 1 / 60,
    elapsed: 0,
    playerElapsed: 0,
    scale: 1,
    slowmo: 1,
    paused: false,
    frame: 0,
  };

  const gore = {
    centerOf(char: CharacterInstance, out: THREE.Vector3): boolean {
      const p = positions.get(char);
      if (!p) return false;
      out.copy(p);
      return true;
    },
  };

  const core = {
    ctx: { time, gore, render: { camera } },
    get now() { return time.elapsed; },
    get birth() { return time.elapsed - 1 / 60; },
    lines: {
      bolt(
        from: THREE.Vector3, to: THREE.Vector3, _color: unknown, width: number,
        birth: number, speed: number, length: number, coreGain: number, _minPx?: number, life?: number,
      ) {
        bolts.push({ from: from.clone(), to: to.clone(), width, birth, speed, length, core: coreGain, life });
      },
    },
    vapor: {
      add(
        from: THREE.Vector3, to: THREE.Vector3, birth: number, speed: number, linger: number,
        _color: unknown, alpha: number, width: number, wander: number, _heat: unknown, _seed: number, sOffset = 0,
      ) {
        vapors.push({ from: from.clone(), to: to.clone(), birth, speed, linger, width, wander, alpha, sOffset });
      },
    },
    waves: {
      add(
        x: number, y: number, z: number,
        _nx: number, _ny: number, _nz: number,
        _color: unknown, alpha: number, _birth: number, _life: number,
        radius: number, _band: number, _curve: number, whiten: number,
      ) {
        waves.push({ x, y, z, alpha, radius, whiten });
      },
    },
    shimmer: {
      tube(
        fx: number, fy: number, fz: number, tx: number, ty: number, tz: number,
        radius: number, _birth: number, _speed: number, linger: number, strength: number, open = 0,
      ) {
        tubes.push({ fx, fy, fz, tx, ty, tz, radius, linger, strength, open });
      },
      hoop(x: number, y: number, z: number, _nx: number, _ny: number, _nz: number, radius: number) {
        hoops.push({ x, y, z, radius });
      },
    },
    smoke: {
      begin(_color: unknown, alpha: number, _birth: number, life: number, s0: number, s1: number) {
        curSmoke = { alpha, life, s0, s1 };
        return this;
      },
      add(x: number, y: number, z: number) {
        smokes.push({ x, y, z, ...curSmoke });
      },
    },
  } as unknown as FxCore;

  const pool = new KneeTrailPool(core);

  return {
    pool,
    setPos(char, x, y, z) {
      let v = positions.get(char);
      if (!v) {
        v = new THREE.Vector3();
        positions.set(char, v);
      }
      v.set(x, y, z);
    },
    removeBody(char) {
      positions.delete(char);
    },
    step(dt, scale = 1, realDt = dt) {
      time.scale = scale;
      time.dt = dt;
      time.realDt = realDt;
      time.elapsed += dt;
      time.frame++;
      pool.update();
    },
    bolts,
    vapors,
    tubes,
    waves,
    hoops,
    smokes,
    clearCalls() {
      bolts.length = 0;
      vapors.length = 0;
      tubes.length = 0;
      waves.length = 0;
      hoops.length = 0;
      smokes.length = 0;
    },
  };
}

describe('KneeTrailPool emitter rules (scoutLong body tracer)', () => {
  it('emits nothing during the 1% slow-mo hold, then emits scoutLong bolt + torn wake + shimmer + rings + smoke on release', () => {
    const h = makeHarness();
    const body = fakeChar();
    h.setPos(body, 0, 1.0, 5.4);
    h.pool.start(body);

    // 1.5 s real time at 0.01x world speed (90 frames): body barely moves, zero emission.
    for (let i = 0; i < 90; i++) {
      h.setPos(body, 0, 1.0, 5.4 - i * 0.0005);
      h.step(0.01 / 60, 0.01, 1 / 60);
    }
    expect(h.bolts).toHaveLength(0);
    expect(h.vapors).toHaveLength(0);
    expect(h.tubes).toHaveLength(0);
    expect(h.waves).toHaveLength(0);
    expect(h.hoops).toHaveLength(0);
    expect(h.smokes).toHaveLength(0);
    expect(h.pool.stats().emittingSlots).toBe(0);
    expect(h.pool.stats().visibleLength).toBe(0);

    // Release slow-mo: body rockets along a gentle parabolic arc at 60 m/s along -Z.
    const dt = 1 / 60;
    let z = 5.4;
    let y = 1.0;
    let vy = 4.5;
    for (let i = 0; i < 18; i++) {
      z -= 60 * dt;
      vy -= 9.8 * dt;
      y += vy * dt;
      h.setPos(body, 0, y, z);
      h.step(dt, 1.0, dt);
    }
    const st = h.pool.stats();
    expect(st.emittingSlots).toBe(1);
    expect(h.bolts.length).toBeGreaterThan(0);
    expect(h.vapors.length).toBeGreaterThan(0);
    expect(h.tubes.length).toBe(h.vapors.length);
    // First shimmer tube pinches at origin (open=0), subsequent chained chords stay open (open=1).
    expect(h.tubes[0]!.open).toBe(0);
    if (h.tubes.length > 1) expect(h.tubes[1]!.open).toBe(1);
    // Vapor chords carry strictly increasing positive sOffset so waves/tearing continue seamlessly.
    for (let i = 0; i < h.vapors.length; i++) {
      expect(h.vapors[i]!.sOffset).toBeGreaterThan(0);
      if (i > 0) expect(h.vapors[i]!.sOffset).toBeGreaterThan(h.vapors[i - 1]!.sOffset);
    }
    // Latest bolt head rides directly ON the body's current curved position.
    const lastBolt = h.bolts[h.bolts.length - 1]!;
    expect(lastBolt.to.y).toBeCloseTo(y, 2);
    expect(lastBolt.to.z).toBeCloseTo(z, 2);
    expect(st.visibleLength).toBeGreaterThan(15);
    expect(h.waves.length).toBeGreaterThan(0);
    expect(h.hoops.length).toBe(h.waves.length);
    expect(h.smokes.length).toBeGreaterThan(0);
    // Opacity caps strictly respected.
    for (const w of h.waves) {
      expect(w.alpha).toBeLessThanOrEqual(0.35);
      expect(w.whiten).toBeLessThan(0); // soft Gaussian sonic mode
    }
    for (const s of h.smokes) {
      expect(s.alpha).toBeLessThanOrEqual(0.25);
    }
  });

  it('stops emitting when body speed drops under 10 m/s and fades naturally', () => {
    const h = makeHarness();
    const body = fakeChar();
    const dt = 1 / 60;
    let z = 0;
    h.setPos(body, 0, 1.0, z);
    h.pool.start(body);

    // Fast phase: 50 m/s for 0.2 s.
    for (let i = 0; i < 12; i++) {
      z -= 50 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    expect(h.pool.stats().emittingSlots).toBe(1);

    // Decelerate to 5 m/s (< 10 m/s stop threshold) until smoothed velocity drops under 10 m/s.
    for (let i = 0; i < 10; i++) {
      z -= 5 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    const stopped = h.pool.stats();
    expect(stopped.emittingSlots).toBe(0);
    expect(stopped.lastStopReason).toBe('speed');
    // Already-emitted wake stays active while fading naturally.
    expect(stopped.activeSlots).toBe(1);
    expect(stopped.visibleLength).toBeGreaterThan(0);

    const boltsAfterStop = h.bolts.length;
    const vaporAfterStop = h.vapors.length;
    const smokeAfterStop = h.smokes.length;
    const ringsAfterStop = h.waves.length;
    // Advance past vaporLinger: no new emission, slot releases cleanly.
    for (let i = 0; i < 70; i++) {
      h.step(dt, 1.0);
    }
    expect(h.bolts.length).toBe(boltsAfterStop);
    expect(h.vapors.length).toBe(vaporAfterStop);
    expect(h.smokes.length).toBe(smokeAfterStop);
    expect(h.waves.length).toBe(ringsAfterStop);
    expect(h.pool.stats().activeSlots).toBe(0);
  });

  it('stops emitting immediately on wall/ground impact while existing torn wake fades naturally', () => {
    const h = makeHarness();
    const body = fakeChar();
    const dt = 1 / 60;
    let z = 0;
    h.setPos(body, 0, 1.0, z);
    h.pool.start(body);

    for (let i = 0; i < 8; i++) {
      z -= 55 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    expect(h.pool.stats().emittingSlots).toBe(1);
    h.pool.stop(body);

    const st = h.pool.stats();
    expect(st.emittingSlots).toBe(0);
    expect(st.activeSlots).toBe(1);
    expect(st.lastStopReason).toBe('splat');

    const boltsBefore = h.bolts.length;
    const vaporsBefore = h.vapors.length;
    const ringsBefore = h.waves.length;
    const smokeBefore = h.smokes.length;
    // Even if body moves afterwards, no more emission occurs.
    for (let i = 0; i < 6; i++) {
      z -= 40 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    expect(h.bolts.length).toBe(boltsBefore);
    expect(h.vapors.length).toBe(vaporsBefore);
    expect(h.waves.length).toBe(ringsBefore);
    expect(h.smokes.length).toBe(smokeBefore);
    expect(h.pool.stats().visibleLength).toBeGreaterThan(0);
  });

  it('stops emitting after 1.5 s of flight and caps shock rings at 5 per flight', () => {
    const h = makeHarness();
    const body = fakeChar();
    const dt = 1 / 60;
    let z = 0;
    h.setPos(body, 0, 1.0, z);
    h.pool.start(body);

    // Sustained 60 m/s for 2.0 s (120 m if uncapped): must stop at 1.5 s and emit at most 5 shock rings.
    for (let i = 0; i < 120; i++) {
      z -= 60 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    const st = h.pool.stats();
    expect(st.emittingSlots).toBe(0);
    expect(st.lastStopReason).toBe('timeout');
    expect(st.lastFlightAge).toBeGreaterThanOrEqual(KNEE_TRAIL.maxFlight);
    expect(st.lastFlightAge).toBeLessThan(KNEE_TRAIL.maxFlight + 0.05);
    expect(st.lastRings).toBeLessThanOrEqual(KNEE_TRAIL.ringMax);
    expect(h.waves.length).toBe(KNEE_TRAIL.ringMax);
  });

  it('emits zero shock rings when flight speed stays <= 30 m/s', () => {
    const h = makeHarness();
    const body = fakeChar();
    const dt = 1 / 60;
    let z = 0;
    h.setPos(body, 0, 1.0, z);
    h.pool.start(body);

    for (let i = 0; i < 45; i++) {
      z -= 25 * dt;
      h.setPos(body, 0, 1.0, z);
      h.step(dt, 1.0);
    }
    expect(h.pool.stats().emittingSlots).toBe(1);
    expect(h.waves).toHaveLength(0);
    expect(h.hoops).toHaveLength(0);
    expect(h.bolts.length).toBeGreaterThan(0);
    expect(h.vapors.length).toBeGreaterThan(0);
    expect(h.smokes.length).toBeGreaterThan(0);
    expect(h.pool.stats().visibleLength).toBeGreaterThan(10);
  });

  it('enforces the hard pool cap of 8 simultaneous trails without throwing', () => {
    const h = makeHarness();
    const dt = 1 / 60;
    const bodies: CharacterInstance[] = [];
    for (let i = 0; i < KNEE_TRAIL.slots + 4; i++) {
      const b = fakeChar(i + 1);
      bodies.push(b);
      h.setPos(b, i * 2, 1.0, 0);
      h.pool.start(b);
      h.setPos(b, i * 2, 1.0, -45 * dt);
      h.step(dt, 1.0);
    }
    expect(h.pool.stats().activeSlots).toBeLessThanOrEqual(KNEE_TRAIL.slots);
    expect(h.pool.stats().emittingSlots).toBeLessThanOrEqual(KNEE_TRAIL.slots);
  });

  it('follows the severed upper torso on mid-flight waist split and ignores non-torso limb severs', () => {
    const h = makeHarness();
    const body = fakeChar();
    const dt = 1 / 60;
    h.setPos(body, 0, 1.0, 0);
    h.pool.start(body);
    h.setPos(body, 0, 1.0, -1.0);
    h.step(dt, 1.0);

    // Arm sever (mask[2] === 0): must keep following body.
    const armScene = new THREE.Scene();
    const armRoot = new THREE.Group();
    armRoot.position.set(99, 99, 99);
    armScene.add(armRoot);
    const armMask = new Uint8Array(24);
    armMask[6] = 1;
    h.pool.onLimb(body, { root: armRoot } as unknown as SeveredLimb, armMask);
    h.setPos(body, 0, 1.0, -2.0);
    h.step(dt, 1.0);
    expect(h.bolts[h.bolts.length - 1]!.to.z).toBeCloseTo(-2.0, 2);

    // Waist split (mask[B.chest] === 1): must switch to severed torso limb.
    const torsoScene = new THREE.Scene();
    const torsoRoot = new THREE.Group();
    torsoRoot.position.set(0.5, 1.4, -3.2);
    torsoScene.add(torsoRoot);
    const torsoMask = new Uint8Array(24);
    torsoMask[B.chest] = 1;
    h.pool.onLimb(body, { root: torsoRoot } as unknown as SeveredLimb, torsoMask);
    h.setPos(body, 0, 1.0, -2.5); // pelvis moves separately
    h.step(dt, 1.0);
    expect(h.bolts[h.bolts.length - 1]!.to.x).toBeCloseTo(0.5, 2);
    expect(h.bolts[h.bolts.length - 1]!.to.z).toBeCloseTo(-3.2, 2);
  });
});

function fullCharacter(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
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

describe('co-op guest path invokes the same flying-knee trail emitter', () => {
  function guestWorld() {
    const kneeTrail = vi.fn();
    const kneeTrailStop = vi.fn();
    const player = {
      position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0),
      velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
      grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0,
    };
    const gore = {
      wound: vi.fn(() => false),
      headPellets: vi.fn(() => 1),
      stripLimb: vi.fn(() => true),
      sever: vi.fn((char: CharacterInstance, region: GoreRegion) => {
        (char.severed as Set<GoreRegion>).add(region);
        return { regions: [region], stump: new THREE.Vector3() };
      }),
      knockdown: vi.fn(() => true),
      downed: vi.fn(() => null),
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
    };
    const fx = new Proxy(
      { kneeTrail, kneeTrailStop } as Record<string, unknown>,
      { get: (t, k) => (typeof k === 'string' && k in t ? t[k] : () => undefined) },
    ) as unknown as Ctx['fx'];
    const ctx: Ctx = makeCtx({
      fx,
      gore: gore as unknown as Ctx['gore'],
      player: player as unknown as Ctx['player'],
      characters: { spawn: (id: EnemyId) => fullCharacter(id) } as unknown as Ctx['characters'],
      audio: { play: vi.fn(), playOneOf: vi.fn(), startLoop: () => null } as unknown as Ctx['audio'],
    });
    (ctx as { progression: unknown }).progression = { isActive: () => false };
    const manager = new EnemyManager(ctx);
    const enemy = manager.spawn('trooper', new THREE.Vector3(0, 0, -5))!;
    enemy.dist = 5;
    enemy.inView = true;
    return { ctx, manager, enemy, kneeTrail, kneeTrailStop };
  }

  const told = (extra: Partial<HitFacts>): HitFacts => ({ ...newFacts(), ...extra });

  it('starts the trail on guest DamageModel.show for non-lethal flyingKnee and ignores ordinary kick', () => {
    const { manager, enemy, kneeTrail, kneeTrailStop } = guestWorld();
    const regularKick: DamageInfo = {
      amount: 25, type: 'melee', point: new THREE.Vector3(0, 1.1, -5), dir: new THREE.Vector3(0, 0, -1),
      force: 180, source: 'kick', region: 'chest', bone: B.chest,
    };
    manager.showDamage(enemy, regularKick, told({ amount: 25, level: 'thrown', strength: 0.8 }), null);
    expect(kneeTrail).not.toHaveBeenCalled();

    const flyingKnee: DamageInfo = {
      amount: 45, type: 'melee', point: new THREE.Vector3(0, 1.1, -5), dir: new THREE.Vector3(0, 0, -1),
      force: 260, source: 'flyingKnee', region: 'chest', bone: B.chest,
    };
    // Spawn a fresh standing trooper for the flying knee non-lethal hit.
    const standing = manager.spawn('trooper', new THREE.Vector3(2, 0, -5))!;
    manager.showDamage(standing, flyingKnee, told({ amount: 45, level: 'thrown', strength: 0.85 }), null);
    expect(kneeTrail).toHaveBeenCalledWith(standing.char);

    // Wall splat hit from host stops the trail on guest too.
    const splatHit: DamageInfo = {
      amount: 30, type: 'crush', point: new THREE.Vector3(2, 1.1, -9), dir: new THREE.Vector3(0, 0, -1),
      force: 300, source: 'wallSplat', region: 'chest', bone: B.chest,
    };
    manager.showDamage(standing, splatHit, told({ amount: 30, level: 'thrown', strength: 0.85 }), null);
    expect(kneeTrailStop).toHaveBeenCalledWith(standing.char);
  });

  it('starts the trail on guest DamageModel.killShown for lethal flyingKnee and stops on KickKills.applyRemote', () => {
    const { ctx, manager, enemy, kneeTrail, kneeTrailStop } = guestWorld();
    const lethalKnee: DamageInfo = {
      amount: 120, type: 'melee', point: new THREE.Vector3(0, 1.1, -5), dir: new THREE.Vector3(0, 0, -1),
      force: 260, source: 'flyingKnee', region: 'chest', bone: B.chest,
    };
    manager.replayDeath(enemy, lethalKnee, false);
    expect(kneeTrail).toHaveBeenCalledWith(enemy.char);

    // Remote host ksplat arrives on guest -> KickKills.applyRemote stops the flight trail.
    const kicks = new KickKills(ctx);
    kicks.watch(enemy.char, 42);
    kicks.applyRemote(42, new THREE.Vector3(0, 1.1, -9), new THREE.Vector3(0, 0, 1), 35, { head: false, limbs: 0, split: false });
    expect(kneeTrailStop).toHaveBeenCalledWith(enemy.char);
  });
});

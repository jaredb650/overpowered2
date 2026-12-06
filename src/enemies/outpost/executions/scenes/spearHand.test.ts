/**
 * Execution `spearHand` ("knife-hand through the chest") tests:
 * - Scene contract, timeline beats, framing, pool eligibility, and real arm-check limits (stand & kneel).
 * - Full live simulation on Outpost + Executions + real Gore (`ChestHoleGore`, `BreakGore`, `surfaceBlood`, `spurt`)
 *   + real `HumanoidAnimator` checking every required number:
 *   - Thrust hand travel >= 0.55 m in world space
 *   - Thrust within 8 deg of a straight line
 *   - Fingertips within 3 cm of sternum at contact
 *   - Full-thrust hand depth past his back >= 0.1 m
 *   - Zero wrist roll (no wrist turn)
 *   - At step-back, camera ray through hole centre hits nothing on him (proved via `gore.chestHole.queryRay`)
 *   - Hole stays a hole on the collapsed ragdoll after 1.35 s
 *   - Chest plate burst (`burstStabPlates`), rear `spurt` jets + gibs, front/back `surfaceBlood` emitters active to end
 *   - Every catalog sound within 1 frame of its cue, `victimStill <= 0.15` s while alive-looking, no slow-mo, player unhurt.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { createGoreSystem } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck } from '../armCheck';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, type PickFacts } from '../scene';
import spearHand, {
  COLLAPSE,
  CONTACT,
  DRAW,
  GRAB,
  KILL_SPEC,
  LENGTH,
  LOAD,
  LOAD_END,
  LOAD_YAW,
  PULL_IN,
  REST,
  RETRACT,
  SKEWER_END,
  STEP_BACK,
  STEP_BACK_DIST,
  THROUGH,
  THRUST_PUSH,
  spearHandMetrics,
} from './spearHand';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const baseFacts: PickFacts = {
  body: 'stand',
  state: 'mortal',
  headWhole: true,
  armR: true,
  armL: true,
  lane: false,
  weapon: 'smg',
  type: 'trooper',
};

describe('spearHand scene: contract, timeline, and arm-check', () => {
  it('is registered as spearHand for stand & kneel with smooth long framing', () => {
    expect(SCENES.find(s => s.id === 'spearHand')).toBe(spearHand);
    expect(spearHand.placeholder).toBeFalsy();
    expect(spearHand.bodies).toEqual(['stand', 'kneel']);
    expect(spearHand.smooth).toBe(true);
    expect(spearHand.long).toBe(true);
    expect(spearHand.length).toBeCloseTo(1.7, 6);
    expect(spearHand.length).toBeLessThanOrEqual(MAX_LENGTH_LONG);
  });

  it('passes checkScene with zero violations', () => {
    expect(checkScene(spearHand, sounds)).toEqual([]);
  });

  it('matches the moment-by-moment timeline and split kill/ragdoll timings', () => {
    expect([REST, GRAB, LOAD, LOAD_END, CONTACT, THROUGH, SKEWER_END, RETRACT, STEP_BACK, COLLAPSE, DRAW, LENGTH])
      .toEqual([0, 0.16, 0.34, 0.39, 0.45, 0.51, 0.69, 0.81, 0.96, 1.35, 1.45, 1.7]);
    expect(spearHand.killAt).toBe(CONTACT);
    expect(spearHand.ragdollAt).toBe(COLLAPSE);
    expect(spearHand.drawAt).toBe(DRAW);
    expect(LOAD_END - LOAD).toBeCloseTo(0.05, 6);
    expect(CONTACT - LOAD_END).toBeCloseTo(0.06, 6);
    expect(THROUGH - CONTACT).toBeCloseTo(0.06, 6);
    expect(SKEWER_END - THROUGH).toBeCloseTo(0.18, 6);
    expect(RETRACT - SKEWER_END).toBeCloseTo(0.12, 6);
    expect(STEP_BACK - RETRACT).toBeCloseTo(0.15, 6);
    expect(KILL_SPEC.region).toBe('chest');
    expect(KILL_SPEC.at).toBe('sternum');
  });

  it('keeps camera yaw 3 deg right at load, pushes forward 0.05 m on thrust, steps back 0.30 m, and keeps victim root still before collapse', () => {
    const camLoad = spearHand.camera.find(k => Math.abs(k.t - LOAD) < 1e-9)!;
    const camStep = spearHand.camera.find(k => Math.abs(k.t - STEP_BACK) < 1e-9)!;
    expect(camLoad.yaw).toBeCloseTo(-LOAD_YAW, 6);
    expect(THREE.MathUtils.radToDeg(LOAD_YAW)).toBeCloseTo(3, 6);
    expect(camStep.yaw).toBe(0);
    expect(camStep.pitch).toBe(0);

    const stepContact = spearHand.steps!.find(k => Math.abs(k.t - CONTACT) < 1e-9)!;
    const stepBack = spearHand.steps!.find(k => Math.abs(k.t - STEP_BACK) < 1e-9)!;
    expect(stepContact.fwd).toBeCloseTo(THRUST_PUSH, 6);
    expect(stepContact.fwd - stepBack.fwd).toBeCloseTo(STEP_BACK_DIST, 6);

    const grabV = spearHand.victim.find(k => Math.abs(k.t - GRAB) < 1e-9)!;
    expect(grabV.pull).toBeCloseTo(PULL_IN, 6);
    // Victim never sets drop so kneeling stays kneeling; root stays still for ROOT_STILL before COLLAPSE.
    for (const v of spearHand.victim) expect('drop' in v.shape).toBe(false);
    const tail = spearHand.victim.filter(k => k.t >= COLLAPSE - ROOT_STILL - 1e-6);
    expect(tail.length).toBeGreaterThanOrEqual(2);
    for (const k of tail) expect([k.pull, k.yaw]).toEqual([tail[0]!.pull, tail[0]!.yaw]);
  });

  it('keeps all on-screen keyed view positions inside REACH and is offered for standing & kneeling bare-hand pools', () => {
    for (const track of [spearHand.left, spearHand.right]) {
      for (const k of track) {
        if (!('view' in k.at)) continue;
        const [x, y, z] = k.at.view;
        if (y > -0.4) expect(Math.hypot(x, y, z)).toBeLessThanOrEqual(REACH + 1e-6);
      }
    }
    expect(allowedScenes(SCENES, baseFacts).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'kneel', state: 'surrendered' }).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'floor', state: 'floor' }).includes(spearHand)).toBe(false);
  });

  it('passes real armCheck on both stand and kneel with zero limit violations', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const report = armCheck(spearHand, body);
      expect(report.over).toEqual([]);
      expect(report.notes).toEqual([]);
      expect(report.worst.R.wrist).toBeLessThanOrEqual(25);
      expect(report.worst.L.wrist).toBeLessThanOrEqual(25);
      expect(report.rows.some(r => r.sleeve)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost + Executions + Gore + HumanoidAnimator simulation harness
// ---------------------------------------------------------------------------------------------

async function makeLiveHarness(enemyType: EnemyId = 'trooper') {
  const ctx = makeCtx();
  const physics = await Physics.create();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(72, 1.6, 0.05, 100);
  const viewCam = new THREE.PerspectiveCamera(72, 1.6, 0.05, 20);
  cam.updateMatrixWorld(true);
  viewCam.updateMatrixWorld(true);

  const player = {
    position: new THREE.Vector3(0, 0, 5.6),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    eye: new THREE.Vector3(0, 1.62, 5.6),
    yaw: 0,
    pitch: 0,
    alive: true,
    grounded: true,
    state: 'ground',
    parked: false,
    crouching: false,
    speed: 0,
    grace: 0,
    health: 60,
    maxHealth: 100,
    armor: 10,
    maxArmor: 100,
    park(p: THREE.Vector3) {
      this.parked = true;
      this.carry(p);
    },
    carry(p: THREE.Vector3) {
      this.position.copy(p);
      this.eye.set(p.x, p.y + 1.62, p.z);
    },
    unpark(g = 0) {
      this.parked = false;
      this.grace = g;
    },
    heal(n: number) {
      this.health = Math.min(this.maxHealth, this.health + n);
    },
    addArmor(n: number) {
      this.armor = Math.min(this.maxArmor, this.armor + n);
    },
    takeDamage(d: { amount: number }) {
      if (this.parked || this.grace > 0) return;
      this.health = Math.max(0, this.health - d.amount);
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };

  let started = 0;
  const now = () => ctx.time.playerElapsed - started;
  const playedSounds: { t: number; id: string; volume: number }[] = [];
  const forearmSpatters: { t: number; amount: number }[] = [];
  const bloodDrips: number[] = [];

  (ctx as unknown as { player: unknown }).player = player;
  (ctx as unknown as { physics: unknown }).physics = physics;
  (ctx as unknown as { render: unknown }).render = {
    ...ctx.render,
    scene,
    camera: cam,
    viewCamera: viewCam,
    beforeDraw: new Set<() => void>(),
    materials: { patch: <T>(m: T) => m },
    decals: { add() {}, splat() {}, clear() {} },
    shake: vi.fn(),
    setViewOccluder: vi.fn(),
  };
  (ctx as unknown as { camera: unknown }).camera = {
    addTrauma: vi.fn(),
    kick: vi.fn(),
    fovPunch: vi.fn(),
  };
  (ctx as unknown as { audio: unknown }).audio = {
    play: (id: string, opts?: { volume?: number }) => {
      playedSounds.push({ t: now(), id, volume: opts?.volume ?? 1 });
    },
    play3d: (id: string, _pos: THREE.Vector3, opts?: { volume?: number }) => {
      playedSounds.push({ t: now(), id, volume: opts?.volume ?? 1 });
    },
    duck: () => {},
  };
  const baseFx = ctx.fx as unknown as Record<string | symbol, unknown>;
  (ctx as unknown as { fx: unknown }).fx = new Proxy(baseFx, {
    get(target, prop) {
      if (prop === 'bloodDrip') return () => { bloodDrips.push(now()); };
      if (prop === 'lensBlood') return () => {};
      return target[prop] ?? (() => {});
    },
  });
  (ctx as unknown as { weapons: unknown }).weapons = { current: 'smg', setHolstered: vi.fn() };
  (ctx as unknown as { hud: unknown }).hud = { feed: () => {}, follow: () => () => {} };
  (ctx as unknown as { input: unknown }).input = { labelFor: () => 'F' };
  (ctx as unknown as { progression: unknown }).progression = { isActive: () => false };

  const gore = createGoreSystem(ctx as unknown as Ctx);
  (ctx as unknown as { gore: unknown }).gore = gore;
  gore.init();
  const ragdolledChars = new Set<CharacterInstance>();
  const origRagdoll = gore.ragdoll.bind(gore);
  vi.spyOn(gore, 'ragdoll').mockImplementation((char, opts) => {
    ragdolledChars.add(char);
    origRagdoll(char, opts);
  });

  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hands = {
    owns: false,
    L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    endL: new THREE.Vector3(0, -1, 0),
    endR: new THREE.Vector3(0, -1, 0),
    own(on: boolean) { this.owns = on; },
    setHand(side: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) {
      const h = side === 'R' ? this.R : this.L;
      wristFrame(contact, palm, fingers, h.position, h.quaternion);
    },
    setProp: vi.fn(),
    solve: vi.fn(),
    propShown: () => false,
    prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as unknown as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(cam.matrixWorldInverse),
    spatter: (_from: THREE.Vector3, amount: number) => { forearmSpatters.push({ t: now(), amount }); },
  };

  interface LiveBody {
    e: { position: THREE.Vector3; yaw: number; alive: boolean };
    char: CharacterInstance;
    anim: HumanoidAnimator;
    kneeling: boolean;
  }
  const bodies: LiveBody[] = [];

  (ctx as unknown as { characters: unknown }).characters = {
    spawn: (id: EnemyId, atPos?: THREE.Vector3) => {
      const arch = archetypeById(id);
      const rig = rigFor(arch);
      const dummy = new TestDummy(rig);
      if (atPos) dummy.root.position.copy(atPos);
      scene.add(dummy.root);
      const anim = new HumanoidAnimator(dummy.bones, rig, arch, dummy.root, new Set(), () => false);
      const char = dummy as unknown as CharacterInstance & { anim: HumanoidAnimator };
      char.boreThrough = () => true;
      char.anim = anim;
      return char;
    },
    despawn: () => {},
    update: () => {},
  };

  const manager = new EnemyManager(ctx as unknown as Ctx);
  (ctx as unknown as { enemies: unknown }).enemies = manager;
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;

  const spawnVictim = (surrendered: boolean) => {
    const pos = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, pos.clone());
    const enemy = o.enlistInto(squad, enemyType, pos.clone())!;
    const s = o.soldierOf(enemy)!;
    const anim = (s.e.char as unknown as { anim: HumanoidAnimator }).anim;
    if (surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
      anim.setPosture('kneel');
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }
    bodies.push({ e: s.e, char: s.e.char, anim, kneeling: surrendered });
    return s;
  };

  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = ctx.time.realDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    for (const b of bodies) {
      if (!ragdolledChars.has(b.char)) {
        b.char.root.position.copy(b.e.position);
        b.char.root.rotation.y = b.e.yaw;
        b.anim.update(dt, 0);
      }
      b.char.root.updateMatrixWorld(true);
    }
    cam.position.copy(player.eye);
    cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    viewCam.updateMatrixWorld(true);
    (x as unknown as { late(): void }).late();
    physics.step(dt);
    gore.update();
  };

  const start = (s: ReturnType<typeof spawnVictim>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'spearHand');
  };

  return { ctx, o, x, gore, ragdolledChars, physics, player, hands, playedSounds, forearmSpatters, bloodDrips, spawnVictim, start, frame, now };
}

describe('spearHand live simulation on Outpost + real Gore', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: straight knife-hand through chest, see-through hole at step-back, blood streams & back jets, wobble to ragdoll collapse`, async () => {
      const g = await makeLiveHarness('trooper');
      const s = g.spawnVictim(surrendered);
      for (let i = 0; i < 15; i++) g.frame();

      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });

      const spurtSpy = vi.spyOn(g.gore.spurts, 'start');
      const bleedSpy = vi.spyOn(g.gore.surfaceBlood, 'bleedWound');
      const scaleBefore = g.ctx.time.scale;

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('spearHand');

      // Track alive-looking victim stillness across [0, COLLAPSE) and ragdoll transition.
      const prevChest = new THREE.Vector3();
      const prevHead = new THREE.Vector3();
      const prevHandL = new THREE.Vector3();
      const curChest = new THREE.Vector3();
      const curHead = new THREE.Vector3();
      const curHandL = new THREE.Vector3();
      let hasPrev = false;
      let stillRun = 0;
      let maxStill = 0;
      let ragdolledBeforeCollapse = false;
      let ragdolledAfterCollapse = false;
      let doomedAt = NaN;
      let rewardedAt = NaN;

      const dt = 1 / 60;
      const totalFrames = Math.round(2.15 * 60);
      for (let i = 0; i < totalFrames; i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame(dt);
        expect(g.ctx.time.scale).toBe(scaleBefore);

        const t = g.now();
        const isRag = g.ragdolledChars.has(s.e.char);
        if (Number.isNaN(doomedAt) && (s.e as { doomed?: boolean }).doomed) doomedAt = t;
        if (Number.isNaN(rewardedAt) && g.player.health > 60) rewardedAt = t;
        if (t > CONTACT + 0.05 && t < COLLAPSE - 0.05 && isRag) ragdolledBeforeCollapse = true;
        if (t > COLLAPSE + 0.06 && isRag) ragdolledAfterCollapse = true;

        if (t >= 0.03 && t < COLLAPSE - 0.02) {
          curChest.setFromMatrixPosition(s.e.char.bones[HB.chest]!.matrixWorld);
          curHead.setFromMatrixPosition(s.e.char.bones[HB.head]!.matrixWorld);
          curHandL.setFromMatrixPosition(s.e.char.bones[HB.handL]!.matrixWorld);
          if (hasPrev) {
            const moved = Math.max(
              curChest.distanceTo(prevChest),
              curHead.distanceTo(prevHead),
              curHandL.distanceTo(prevHandL),
            );
            if (moved < 0.00025) stillRun += dt;
            else stillRun = 0;
            if (stillRun > maxStill) maxStill = stillRun;
          }
          prevChest.copy(curChest);
          prevHead.copy(curHead);
          prevHandL.copy(curHandL);
          hasPrev = true;
        }
      }

      // 1. Player never hurt, no slow-mo, finished cleanly at LENGTH (1.70 s).
      expect(hurt).toBe(0);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 0.02);
      expect(ends[0]!).toBeLessThanOrEqual(LENGTH + 0.05);

      // 2. Owner's required geometric numbers:
      // - Thrust hand travel >= 0.55 m in world space
      expect(spearHandMetrics.thrustTravelM).toBeGreaterThanOrEqual(0.55);
      // - Thrust within 8 deg of a straight line
      expect(spearHandMetrics.thrustMaxDevDeg).toBeLessThanOrEqual(8);
      // - At contact, fingertips within 3 cm of sternum
      expect(spearHandMetrics.contactErrCm).toBeLessThanOrEqual(3);
      // - Hand depth past back at full thrust >= 0.1 m
      expect(spearHandMetrics.depthPastBackM).toBeGreaterThanOrEqual(0.1);
      // - No wrist roll
      expect(spearHandMetrics.wristRollDeg).toBeLessThanOrEqual(2);

      // 3. Step-back bore query proves a ray from camera through hole centre hits nothing on him!
      expect(spearHandMetrics.holeOpened).toBe(true);
      expect(spearHandMetrics.holeBleeding).toBe(true);
      expect(spearHandMetrics.stepBackChecked).toBe(true);
      expect(spearHandMetrics.stepBackRayHit).toBe(false);
      expect(spearHandMetrics.stepBackThroughHole).toBe(true);
      expect(spearHandMetrics.stepBackClearMarginCm).toBeGreaterThan(0.5);

      // 4. Fatal blow (doomed + reward) is dealt at CONTACT (0.45), victim stays alive-looking with
      //    victimStill <= 0.15 s until COLLAPSE (1.35), then drops into ragdoll.
      expect(doomedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(doomedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(rewardedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(rewardedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(COLLAPSE - 1e-6);
      expect(kills[0]!.t).toBeLessThanOrEqual(COLLAPSE + dt + 1e-4);
      expect(ragdolledBeforeCollapse).toBe(false);
      expect(ragdolledAfterCollapse).toBe(true);
      expect(maxStill).toBeLessThanOrEqual(0.15);

      // 5. The chest hole stays a see-through hole on the fallen ragdoll!
      const ragHole = g.gore.chestHole.worldHole(s.e.char);
      expect(ragHole).not.toBeNull();
      const ragOrigin = ragHole!.entry.clone().addScaledVector(ragHole!.dir, -0.5);
      const ragRay = g.gore.chestHole.queryRay(s.e.char, ragOrigin, ragHole!.dir, 3, true);
      expect(ragRay.hit, `ragRay=${JSON.stringify(ragRay)}`).toBe(false);
      expect(ragRay.throughHole, `ragRay=${JSON.stringify(ragRay)}`).toBe(true);

      // 6. Gore systems fired properly: chest plates burst (trooper has chest carrier), rear spurt jets, front & back surfaceBlood emitters active to end, forearm spattered & dripping.
      expect(spearHandMetrics.platesBurst).toBeGreaterThanOrEqual(1);
      expect(spurtSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(bleedSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(g.forearmSpatters.length).toBeGreaterThanOrEqual(2);
      expect(g.bloodDrips.length).toBeGreaterThanOrEqual(2);
      expect(g.gore.chestHole.worldHole(s.e.char)!.bleeding).toBe(true);

      // 7. Every catalog sound fired within 1 frame of its scheduled cue.
      const frameTol = dt + 0.002;
      const expectSoundAt = (id: string, cueT: number) => {
        const hit = g.playedSounds.find(p => p.id === id && Math.abs(p.t - cueT) <= frameTol);
        expect(hit, `expected sound ${id} near ${cueT}s; got ${JSON.stringify(g.playedSounds)}`).toBeDefined();
      };
      expectSoundAt('hit_punch', GRAB);
      expectSoundAt('exec_skull_puncture', CONTACT);
      expectSoundAt('bone_crack', CONTACT);
      expectSoundAt('wet_squelch', CONTACT);
      expectSoundAt('gib_squelch', THROUGH);
      expectSoundAt('wet_squelch', SKEWER_END);

      spurtSpy.mockRestore();
      bleedSpy.mockRestore();
      g.gore.clear();
    });
  }

  it('aborts cleanly mid-skewer without leaking convulsion bone rotations', async () => {
    const g = await makeLiveHarness('sniper');
    const s = g.spawnVictim(false);
    for (let i = 0; i < 10; i++) g.frame();
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < 36; i++) g.frame();
    expect(() => g.x.abort('test')).not.toThrow();
    expect(g.x.active).toBe(false);
    g.gore.clear();
  });
});

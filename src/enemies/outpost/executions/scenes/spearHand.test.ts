/**
 * Execution `spearHand` ("knife-hand through the chest") tests (Section 10 of spear-hand-neon-guide.md):
 * - Exports `SPEAR_HAND_LIMITS` constants matching every measured check of Section 10.
 * - Verifies contract (`checkScene`, Check 11), key tables' own geometry, gore arithmetic (Check 12), and `armCheck`
 *   on both `stand` and `kneel` (Checks 4b, 13).
 * - Runs live simulation on Outpost + Executions + real Gore (`ChestHoleGore`, `surfaceBlood`, `spurt`) + real
 *   `HumanoidAnimator` checking 2a, 2b, 2c, 2d, 3, 4a, 5a, 12, split kill/ragdoll timing, no slow-mo, and sound cues.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { ChestHoleTuning, clearLobeRadius } from '../../../../gore/chestHole';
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
  BLADE,
  CLEAR,
  CONTACT,
  DEEP,
  DEEP_DEPTH,
  DRAW,
  EXTENDED,
  GO,
  GRAB,
  LENGTH,
  LOADED,
  LOOK,
  OUT,
  PULL,
  SHOVE,
  START,
  THROW_KILL,
  WIND,
  WOUND,
  spearHandMetrics,
} from './spearHand';

/** Section 10 limits, exported so game-run measurements compare against the exact same constants. */
export const SPEAR_HAND_LIMITS = {
  victimStillMaxS: 0.15,
  thrustTravelMinM: 0.26,
  thrustMaxDevDeg: 3,
  thrustScreenHeightMinPct: 20,
  deepTipPastSternumTolM: 0.02,
  deepPalmPastBackMinM: 0.09,
  wristShareMax: 0.3,
  wristRollMaxDeg: 5,
  wristAnyMaxDeg: 40,
  wristKeyMaxDeg: 25,
  contactErrMaxCm: 4,
  contactErrLMaxCm: 2,
  chestToChestMaxM: 0.32,
  headCamRightMinM: 0.2,
  headCamAheadMaxM: 0.15,
  camNearestMinM: 0.22,
  deepPalmX: [55, 88] as const,
  deepPalmY: [58, 82] as const,
  lookSternumX: [47, 53] as const,
  lookSternumY: [46, 54] as const,
  lookAlignMaxPct: 3,
  lookClearMarginMinM: 0.03,
  lookHoleWidthMinPct: 13,
  lookArmClearMinPct: 14,
  hipsRiseMaxM: 0.02,
  maxUnplantedS: 0.25,
  landChestFrontUpMin: 0.9,
  landFeetTowardMinM: 0.8,
  landHipsHeightMaxM: 0.2,
  camRate440_860Max: 60,
  camAccel440_860Max: 3000,
  camRate860_1580Max: 260,
  camAccel860_1580Max: 8000,
  camRate1580_2400Max: 220,
  camAccel1580_2400Max: 6000,
  clearDiaMinM: 0.13,
} as const;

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

describe('spearHand scene: contract, key tables, gore arithmetic, and armCheck', () => {
  it('matches the Section 4 header and passes checkScene with zero violations (Check 11)', () => {
    expect(SCENES.find(s => s.id === 'spearHand')).toBe(spearHand);
    expect(spearHand.placeholder).toBeFalsy();
    expect(spearHand.bodies).toEqual(['stand', 'kneel']);
    expect(spearHand.long).toBe(true);
    expect(spearHand.smooth).toBe(true);
    expect(spearHand.length).toBeCloseTo(2.4, 6);
    expect(spearHand.length).toBeLessThanOrEqual(MAX_LENGTH_LONG);
    expect(spearHand.fov).toBe(80);
    expect(spearHand.killAt).toBe(CONTACT);
    expect(spearHand.ragdollAt).toBe(SHOVE);
    expect(spearHand.drawAt).toBe(DRAW);
    expect(spearHand.kill).toBeNull();
    expect(spearHand.framing).toEqual({
      stand: { dist: 0.62, aim: 'sternum', drop: 0.02 },
      kneel: { dist: 0.55, aim: 'sternum', drop: 0.02 },
    });
    expect(checkScene(spearHand, sounds)).toEqual([]);
  });

  it('matches the fixed timeline and pool eligibility', () => {
    expect([START, GRAB, BLADE, LOADED, GO, CONTACT, DEEP, PULL, CLEAR, OUT, LOOK, WIND, WOUND, SHOVE, EXTENDED, DRAW, LENGTH])
      .toEqual([0, 0.18, 0.26, 0.34, 0.38, 0.44, 0.56, 0.86, 1.0, 1.08, 1.18, 1.4, 1.48, 1.58, 1.66, 2.25, 2.4]);
    expect(SHOVE - WOUND).toBeCloseTo(ROOT_STILL, 6);
    expect(THROW_KILL.region).toBe('chest');
    expect(THROW_KILL.at).toBe('collar');
    expect(THROW_KILL.fling?.speed).toBe(2.6);

    expect(allowedScenes(SCENES, baseFacts).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'kneel', state: 'surrendered' }).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, type: 'brute' }).includes(spearHand)).toBe(false);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'floor', state: 'floor' }).includes(spearHand)).toBe(false);
  });

  it('satisfies all key-table invariants (Section 12 & 13)', () => {
    // Victim: every key has pull, lift, yaw; lift <= 0; UP from 0.18 on; no root keys after WOUND (1.48).
    for (const v of spearHand.victim) {
      expect(typeof v.pull).toBe('number');
      expect(typeof v.lift).toBe('number');
      expect(typeof v.yaw).toBe('number');
      expect(v.lift!).toBeLessThanOrEqual(0);
      expect(v.t).toBeLessThanOrEqual(WOUND + 1e-6);
      if (v.t === 0) {
        expect('drop' in v.shape).toBe(false);
      } else {
        expect(v.shape.kneel).toBe(0);
        expect(v.shape.drop).toBe(0);
        expect(v.shape.shift).toBe(0);
      }
    }

    // Camera: free = 1 from 0.44 through 0.98, 0 elsewhere; dead stop at DEEP.
    for (const c of spearHand.camera) {
      if (c.t >= CONTACT - 1e-6 && c.t <= 0.98 + 1e-6) expect(c.free).toBe(1);
      else expect(c.free ?? 0).toBe(0);
    }
    expect(spearHand.camera.find(c => Math.abs(c.t - DEEP) < 1e-6)?.hold).toBe('dead');

    // Steps: side step -0.20 at DEEP ('dead'), back to 0 at OUT, wind -0.03 at WOUND..SHOVE, shove +0.03 at EXTENDED ('dead').
    const stepAt = (t: number) => spearHand.steps!.find(s => Math.abs(s.t - t) < 1e-6)!;
    expect(stepAt(DEEP).right).toBe(-0.2);
    expect(stepAt(DEEP).hold).toBe('dead');
    expect(stepAt(OUT).right).toBe(0);
    expect(stepAt(WOUND).fwd).toBe(-0.03);
    expect(stepAt(EXTENDED).fwd).toBe(0.03);
    expect(stepAt(EXTENDED).hold).toBe('dead');

    // Every on-screen keyed view spot within REACH.
    for (const track of [spearHand.left, spearHand.right]) {
      for (const k of track) {
        if (!('view' in k.at)) continue;
        const [x, y, z] = k.at.view;
        if (y > -0.4) expect(Math.hypot(x, y, z)).toBeLessThanOrEqual(REACH + 1e-6);
      }
    }

    // Gore hole arithmetic (Check 12).
    const clearDia = clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth) * 2;
    expect(clearDia).toBeGreaterThanOrEqual(SPEAR_HAND_LIMITS.clearDiaMinM);
  });

  it('passes real armCheck on both stand and kneel (Checks 4b & 13)', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const report = armCheck(spearHand, body);
      expect(report.notes).toEqual([]);
      expect(report.over).toEqual([]);
      expect(report.worst.R.wrist).toBeLessThanOrEqual(SPEAR_HAND_LIMITS.wristAnyMaxDeg);
      expect(report.worst.L.wrist).toBeLessThanOrEqual(SPEAR_HAND_LIMITS.wristAnyMaxDeg);
      expect(report.rows.some(r => r.sleeve)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Live simulation on Outpost + Executions + Gore + HumanoidAnimator (Node checks: 2a, 2b, 2d, 3, 4a, 5a, 12)
// ---------------------------------------------------------------------------------------------

async function makeLiveHarness(enemyType: EnemyId = 'trooper') {
  const ctx = makeCtx();
  const physics = await Physics.create();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(80, 1.6, 0.1, 100);
  const viewCam = new THREE.PerspectiveCamera(58, 1.6, 0.01, 12);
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
  const armSpatters: { t: number; amount: number; blade: boolean }[] = [];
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
    endL: new THREE.Vector3(-0.32, -0.4, -0.15),
    endR: new THREE.Vector3(0.32, -0.4, -0.15),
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
    toView: (w: THREE.Vector3, out: THREE.Vector3) => {
      out.copy(w).applyMatrix4(cam.matrixWorldInverse);
      const k = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((viewCam.fov * Math.PI) / 360);
      out.x /= k;
      out.y /= k;
      return out.applyMatrix4(viewCam.matrixWorld);
    },
    spatter: (_from: THREE.Vector3, amount: number, blade = false) => { armSpatters.push({ t: now(), amount, blade }); },
  };

  interface LiveBody {
    e: { position: THREE.Vector3; yaw: number; alive: boolean };
    char: CharacterInstance;
    anim: HumanoidAnimator;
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
      const char = dummy as unknown as CharacterInstance & { anim: HumanoidAnimator; cleaned?: boolean };
      char.boreThrough = () => true;
      char.cleanBores = on => { char.cleaned = on; };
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
    bodies.push({ e: s.e, char: s.e.char, anim });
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

  return { ctx, o, x, gore, ragdolledChars, physics, player, hands, playedSounds, armSpatters, bloodDrips, spawnVictim, start, frame, now };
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
    it(`${surrendered ? 'kneeling' : 'standing'}: straight thrust, haul-in, look-through, throw on back, gore and cues`, async () => {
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

      let ragdolledBeforeShove = false;
      let ragdolledAfterShove = false;
      let doomedAt = NaN;
      let rewardedAt = NaN;

      const dt = 1 / 60;
      const totalFrames = Math.round(2.55 * 60);
      for (let i = 0; i < totalFrames; i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame(dt);
        expect(g.ctx.time.scale).toBe(scaleBefore);

        const t = g.now();
        const isRag = g.ragdolledChars.has(s.e.char);
        if (Number.isNaN(doomedAt) && (s.e as { doomed?: boolean }).doomed) doomedAt = t;
        if (Number.isNaN(rewardedAt) && g.player.health > 60) rewardedAt = t;
        if (t > CONTACT + 0.05 && t < SHOVE - 0.05 && isRag) ragdolledBeforeShove = true;
        if (t > SHOVE + 0.06 && isRag) ragdolledAfterShove = true;
      }

      const m = spearHandMetrics;
      const L = SPEAR_HAND_LIMITS;

      // Player unhurt, no slow-mo, finished at LENGTH (2.4 s).
      expect(hurt).toBe(0);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 0.02);
      expect(ends[0]!).toBeLessThanOrEqual(LENGTH + 0.05);

      // 2a–2d: thrust travel, straightness, screen height, depth.
      expect(m.thrustTravelM).toBeGreaterThanOrEqual(L.thrustTravelMinM);
      expect(m.thrustMaxDevDeg).toBeLessThanOrEqual(L.thrustMaxDevDeg);
      expect(m.thrustScreenHeightPct).toBeGreaterThanOrEqual(L.thrustScreenHeightMinPct);
      expect(Math.abs(m.deepTipPastSternumM - DEEP_DEPTH * m.scale)).toBeLessThanOrEqual(L.deepTipPastSternumTolM);
      expect(m.deepPalmPastBackM).toBeGreaterThanOrEqual(L.deepPalmPastBackMinM);

      // 3 & 4a & 5a: wrist share, wrist roll, contact error.
      expect(m.wristShare).toBeLessThanOrEqual(L.wristShareMax);
      expect(m.wristRollDeg).toBeLessThanOrEqual(L.wristRollMaxDeg);
      expect(m.contactErrCm).toBeLessThanOrEqual(L.contactErrMaxCm);

      // 7c: look-through bore ray query passes cleanly through the chest hole.
      expect(m.lookThroughHole).toBe(true);
      expect(m.lookClearMarginM).toBeGreaterThanOrEqual(L.lookClearMarginMinM);

      // 12: gore (hole record, >= 0.13 m clear diameter, both ends bleeding, plates burst, 3 spatter layers, drips).
      expect(m.holeOpened).toBe(true);
      expect(m.clearDiaM).toBeGreaterThanOrEqual(L.clearDiaMinM);
      expect(m.bleedingBack).toBe(true);
      expect(m.bleedingFront).toBe(true);
      expect(m.platesBurst).toBeGreaterThanOrEqual(1);
      expect(spurtSpy.mock.calls.length).toBe(2);
      expect(bleedSpy.mock.calls.length).toBe(2);
      expect(g.armSpatters.length).toBe(3);
      expect(g.armSpatters[0]!.blade).toBe(false);
      expect(g.armSpatters[1]!.blade).toBe(true);
      expect(g.armSpatters[2]!.blade).toBe(true);
      expect(g.bloodDrips.length).toBeGreaterThanOrEqual(8);
      expect((s.e.char as { cleaned?: boolean }).cleaned).toBe(true);

      // Fatal blow at CONTACT (0.44), ragdoll throw at SHOVE (1.58).
      expect(doomedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(doomedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(rewardedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(rewardedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(SHOVE - 1e-6);
      expect(kills[0]!.t).toBeLessThanOrEqual(SHOVE + dt + 1e-4);
      expect(ragdolledBeforeShove).toBe(false);
      expect(ragdolledAfterShove).toBe(true);

      // Hole stays open and see-through on the fallen ragdoll.
      const ragHole = g.gore.chestHole.worldHole(s.e.char);
      expect(ragHole).not.toBeNull();
      expect(ragHole!.bleeding).toBe(true);
      const ragOrigin = ragHole!.entry.clone().addScaledVector(ragHole!.dir, -0.5);
      const ragRay = g.gore.chestHole.queryRay(s.e.char, ragOrigin, ragHole!.dir, 3, true);
      expect(ragRay.hit).toBe(false);
      expect(ragRay.throughHole).toBe(true);

      // Key sounds from Section 9 fire within 1 frame of their scheduled cues.
      const tol = dt + 0.002;
      const expectSound = (id: string, t: number) => {
        const found = g.playedSounds.find(p => p.id === id && Math.abs(p.t - t) <= tol);
        expect(found, `expected ${id} near ${t}s`).toBeDefined();
      };
      expectSound('exec_spear_grab', 0.13);
      expectSound('knife_swing', 0.38);
      expectSound('exec_skull_puncture', 0.44);
      expectSound('bone_crack', 0.44);
      expectSound('exec_spear_ram_impact', 0.44);
      expectSound('flesh_tear', 0.46);
      expectSound('gib_squelch', 0.5);
      expectSound('exec_knife_rip', 0.94);
      expectSound('blood_spill', 1.0);
      expectSound('exec_spear_gurgle', 1.08);
      expectSound('hit_punch', 1.58);

      spurtSpy.mockRestore();
      bleedSpy.mockRestore();
      g.gore.clear();
    });
  }

  it('aborts cleanly mid-hold without throwing', async () => {
    const g = await makeLiveHarness('sniper');
    const s = g.spawnVictim(false);
    for (let i = 0; i < 10; i++) g.frame();
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < 42; i++) g.frame();
    expect(() => g.x.abort('test')).not.toThrow();
    expect(g.x.active).toBe(false);
    g.gore.clear();
  });
});

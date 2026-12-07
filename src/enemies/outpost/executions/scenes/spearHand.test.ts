/**
 * Execution `spearHand` ("knife-hand through the chest + front kick") tests (Section 11 of spear-hand-neon-guide.md):
 * - Exports `SPEAR_HAND_LIMITS` constants matching every measured check of Section 11.
 * - Verifies contract (`checkScene`, Check 15), timeline & cap (Check 18), key tables' own geometry (Checks 7b, 7d, 9a,
 *   9b, 12a–12c), typed leg poses, gore arithmetic (Check 16), `clearExecLeg` cleanup (Check 17), and `armCheck` on both
 *   `stand` and `kneel` (Checks 4b, 13).
 * - Runs live simulation on Outpost + Executions + real Gore (`ChestHoleGore`, `surfaceBlood`, `spurt`, `gibCone`) + real
 *   `HumanoidAnimator` checking thrust, hold, rip-out, let-go, steps, kick kinematics, directed gib burst, gore, and cues.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { ChestHoleTuning, clearLobeRadius } from '../../../../gore/chestHole';
import { createGoreSystem } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { hipOf, kneeOf } from '../../../../weapons/viewmodels/kicks/solve';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck } from '../armCheck';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, type PickFacts } from '../scene';
import spearHand, {
  BACK,
  BLADE,
  CHAMBERED,
  CLEAR,
  CONTACT,
  DEEP,
  DEEP_DEPTH,
  DRAW,
  GO,
  GRAB,
  KICK,
  KICK_GO,
  KICK_KILL,
  LEG_DOWN,
  LEG_HOLD,
  LEG_POSES,
  LENGTH,
  LOADED,
  OUT,
  PULL,
  START,
  STEP_IN,
  THROUGH,
  spearHandMetrics,
} from './spearHand';

/** Section 11 limits, exported so game-run measurements compare against the exact same constants. */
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
  holdDepthTolM: 0.01,
  holdLengthS: 0.22,
  ripOutMaxS: 0.936,
  letGoMin1000M: 0.2,
  eyeToSternumMin1000M: 0.75,
  hipsRiseStandMaxM: 0.02,
  hipsRiseKneelMaxM: 0.03,
  hopMaxS: 0.06,
  ankleMax960_1800M: 0.2,
  feetTravelMinM: 0.3,
  camRate440_780Max: 60,
  camAccel440_780Max: 3000,
  camRate780_1000Max: 260,
  camAccel780_1000Max: 8000,
  camRate1000_1800Max: 170,
  camAccel1000_1800Max: 4500,
  camRate1800_2400Max: 80,
  camAccel1800_2400Max: 3000,
  lookDown1000MaxDeg: 26,
  lookDown1100MaxDeg: 20,
  lookAt2360MaxDeg: 3,
  dazeSternumX: [47, 53] as const,
  dazeSternumY: [47, 55] as const,
  eyeHeight1000MinM: 1.45,
  stepBackMinM: 0.8,
  coilMoveMaxM: 0.01,
  stepInMinM: 0.3,
  chamberKneeAboveHipMinM: 0.2,
  chamberThighMinDeg: 25,
  chamberKneeX: [58, 70] as const,
  chamberKneeY: [66, 80] as const,
  chamberKneeDeg: [70, 95] as const,
  kickSoleTravelMinM: 0.45,
  kickSoleMaxDevDeg: 3,
  kickLastSpeedMinMs: 6,
  contactKneeMinDeg: 155,
  contactSoleErrMaxCm: 4,
  contactSternumX: [47, 53] as const,
  contactSternumY: [49, 57] as const,
  throughPastK1M: 0.12,
  throughPastK1TolM: 0.01,
  contactSoleLevelMaxDeg: 20,
  contactSoleAcrossMaxDeg: 20,
  contactKneeX: [50, 60] as const,
  contactKneeY: [62, 78] as const,
  legHipMinDownPct: 102,
  legRollMaxDeg: 25,
  conePiecesMin: 30,
  coneLimbsWhole: 5,
  coneSlowestMinMs: 4,
  coneWidestMaxRad: 0.7,
  coneHeadingMaxDeg: 3,
  coneTrunkPieces: 6,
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

describe('spearHand scene: contract, key tables, leg poses, gore arithmetic, and armCheck', () => {
  it('matches the Section 4 header, Check 15 (checkScene) and Check 18 (length, ragdollAt, last cue)', () => {
    expect(SCENES.find(s => s.id === 'spearHand')).toBe(spearHand);
    expect(spearHand.placeholder).toBeFalsy();
    expect(spearHand.bodies).toEqual(['stand', 'kneel']);
    expect(spearHand.long).toBe(true);
    expect(spearHand.smooth).toBe(true);
    expect(spearHand.length).toBeCloseTo(2.4, 6);
    expect(spearHand.length).toBeLessThanOrEqual(MAX_LENGTH_LONG);
    expect(spearHand.fov).toBe(80);
    expect(spearHand.killAt).toBe(CONTACT);
    expect(spearHand.ragdollAt).toBe(KICK);
    expect(spearHand.drawAt).toBe(DRAW);
    expect(spearHand.kill).toBeNull();
    expect(spearHand.framing).toEqual({
      stand: { dist: 0.62, aim: 'sternum', drop: 0.02 },
      kneel: { dist: 0.55, aim: 'sternum', drop: 0.02 },
    });
    expect(checkScene(spearHand, sounds)).toEqual([]);
    // Check 18: last cue is at 1.80 and is `call: 'kick'`.
    const lastCue = spearHand.cues[spearHand.cues.length - 1]!;
    expect(lastCue.t).toBe(1.8);
    expect('call' in lastCue && lastCue.call).toBe('kick');
  });

  it('matches the fixed timeline (Check 7b), KICK_KILL, and pool eligibility', () => {
    expect([
      START, GRAB, BLADE, LOADED, GO, CONTACT, DEEP, PULL, CLEAR, OUT,
      BACK, STEP_IN, CHAMBERED, KICK_GO, KICK, THROUGH, LEG_HOLD, LEG_DOWN, DRAW, LENGTH,
    ]).toEqual([
      0, 0.18, 0.26, 0.34, 0.38, 0.44, 0.56, 0.78, 0.92, 1.0,
      1.36, 1.46, 1.66, 1.7, 1.8, 1.88, 1.96, 2.2, 2.25, 2.4,
    ]);
    // Check 7b: hold length is exactly 0.22 s.
    expect(+(PULL - DEEP).toFixed(6)).toBe(SPEAR_HAND_LIMITS.holdLengthS);
    expect(KICK - KICK_GO).toBeCloseTo(ROOT_STILL, 6);
    expect(KICK_KILL).toEqual({
      type: 'melee',
      region: 'chest',
      at: 'sternum',
      dir: [0, 0.1, -1],
      force: 1600,
      over: 100,
      gib: true,
    });

    expect(allowedScenes(SCENES, baseFacts).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'kneel', state: 'surrendered' }).includes(spearHand)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, type: 'brute' }).includes(spearHand)).toBe(false);
    expect(allowedScenes(SCENES, { ...baseFacts, type: 'warden' }).includes(spearHand)).toBe(false);
    expect(allowedScenes(SCENES, { ...baseFacts, type: 'sniper' }).includes(spearHand)).toBe(false);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'floor', state: 'floor' }).includes(spearHand)).toBe(false);
  });

  it('satisfies all key-table invariants (Checks 7d, 9a, 9b, 12a–12c) and typed leg poses', () => {
    // Check 9a & 9b: every victim key has pull >= 0, lift <= 0, yaw; UP from 0.18 on; yaw = 0 at 1.70 and 1.80.
    for (const v of spearHand.victim) {
      expect(typeof v.pull).toBe('number');
      expect(typeof v.lift).toBe('number');
      expect(typeof v.yaw).toBe('number');
      expect(v.pull!).toBeGreaterThanOrEqual(0);
      expect(v.lift!).toBeLessThanOrEqual(0);
      expect(v.t).toBeLessThanOrEqual(KICK + 1e-6);
      if (v.t === 0) {
        expect('drop' in v.shape).toBe(false);
      } else {
        expect(v.shape.kneel).toBe(0);
        expect(v.shape.drop).toBe(0);
        expect(v.shape.shift).toBe(0);
      }
    }
    expect(spearHand.victim.find(v => Math.abs(v.t - KICK_GO) < 1e-6)?.yaw).toBe(0);
    expect(spearHand.victim.find(v => Math.abs(v.t - KICK) < 1e-6)?.yaw).toBe(0);

    // Check 7d key rule: no left-hand key after 0.89 is `on` him.
    for (const k of spearHand.left) {
      if (k.t > 0.89 + 1e-6) expect('on' in k.at).toBe(false);
    }

    // Camera: free = 1 from 0.44 through 0.90, 0 elsewhere; dead stops at DEEP and KICK.
    for (const c of spearHand.camera) {
      if (c.t >= CONTACT - 1e-6 && c.t <= 0.9 + 1e-6) expect(c.free).toBe(1);
      else expect(c.free ?? 0).toBe(0);
    }
    expect(spearHand.camera.find(c => Math.abs(c.t - DEEP) < 1e-6)?.hold).toBe('dead');
    expect(spearHand.camera.find(c => Math.abs(c.t - KICK) < 1e-6)?.hold).toBe('dead');

    // Checks 12a–12c from step keys: step back >= 0.80 m, coil still 1.36..1.46, step in >= 0.30 m.
    const stepAt = (t: number) => spearHand.steps!.find(s => Math.abs(s.t - t) < 1e-6)!;
    expect(stepAt(DEEP).right).toBe(-0.2);
    expect(stepAt(DEEP).hold).toBe('dead');
    expect(stepAt(OUT).fwd).toBe(-0.35);
    expect(stepAt(BACK).fwd).toBe(-1.2);
    expect(stepAt(OUT).fwd - stepAt(BACK).fwd).toBeGreaterThanOrEqual(SPEAR_HAND_LIMITS.stepBackMinM);
    expect(stepAt(STEP_IN).fwd).toBe(stepAt(BACK).fwd);
    expect(stepAt(BACK).hold).toBe(true);
    expect(stepAt(STEP_IN).hold).toBe(true);
    expect(stepAt(CHAMBERED).fwd - stepAt(STEP_IN).fwd).toBeGreaterThanOrEqual(SPEAR_HAND_LIMITS.stepInMinM);
    expect(stepAt(KICK).hold).toBe('dead');
    expect(stepAt(THROUGH).hold).toBe('dead');

    // Typed leg poses (Section 8.3 & 11): hip at least 0.54 m below eye, and visible poses at least 0.30 m ahead.
    expect(LEG_POSES.rest.hip[1]).toBeLessThanOrEqual(-0.54);
    expect(LEG_POSES.chamber.hip[1]).toBeLessThanOrEqual(-0.54);
    expect(LEG_POSES.chamber.hip[2]).toBeLessThanOrEqual(-0.3);
    expect(LEG_POSES.out.hip[1]).toBeLessThanOrEqual(-0.54);
    expect(LEG_POSES.out.hip[2]).toBeLessThanOrEqual(-0.3);

    // Every on-screen keyed view spot within REACH.
    for (const track of [spearHand.left, spearHand.right]) {
      for (const k of track) {
        if (!('view' in k.at)) continue;
        const [x, y, z] = k.at.view;
        if (y > -0.4) expect(Math.hypot(x, y, z)).toBeLessThanOrEqual(REACH + 1e-6);
      }
    }

    // Check 16: gore hole arithmetic.
    const clearDia = clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth) * 2;
    expect(clearDia).toBeGreaterThanOrEqual(SPEAR_HAND_LIMITS.clearDiaMinM);
  });

  it('calls clearExecLeg in both hooks.end and hooks.abort (Check 17)', () => {
    const clearExecLeg = vi.fn();
    const fakeApi = { ctx: { viewmodel: { clearExecLeg } } } as unknown as Parameters<NonNullable<typeof spearHand.hooks>['end'] & ((...a: never[]) => void)>[0];
    spearHand.hooks?.end?.(fakeApi, false);
    expect(clearExecLeg).toHaveBeenCalledTimes(1);
    spearHand.hooks?.abort?.(fakeApi);
    expect(clearExecLeg).toHaveBeenCalledTimes(2);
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
// Minimal exact leg solver matching viewmodels/legs.ts `poseExecLeg` for Node live tests
// ---------------------------------------------------------------------------------------------

const _lz = new THREE.Vector3();
const _lx = new THREE.Vector3();
const _ly = new THREE.Vector3();
const _lm = new THREE.Matrix4();
const _ld = new THREE.Vector3();
const _lk = new THREE.Vector3();
const _lh = new THREE.Vector3();
const _la = new THREE.Vector3();
const _lp = new THREE.Vector3();
const _ls = new THREE.Vector3();
const _lq = new THREE.Quaternion();
const SOLE_OFF: readonly [number, number, number] = [0, -0.112, -0.07];

function solveExecLeg(
  hip: THREE.Vector3,
  sole: THREE.Vector3,
  pole: THREE.Vector3,
  toe: THREE.Vector3,
  out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 },
): void {
  const placeBoot = (h: THREE.Vector3, a: THREE.Vector3): void => {
    kneeOf(h, a, pole, _lk);
    hipOf(h, a, h);
    _ld.subVectors(a, _lk).negate();
    _lz.copy(toe).negate().normalize();
    _lx.crossVectors(_ld, _lz);
    if (_lx.lengthSq() < 1e-6) _lx.set(1, 0, 0);
    _lx.normalize();
    _ly.crossVectors(_lz, _lx);
    _lm.makeBasis(_lx, _ly, _lz);
    _lq.setFromRotationMatrix(_lm);
  };
  _la.copy(sole);
  for (let n = 0; n < 4; n++) {
    placeBoot(_lh.copy(hip), _la);
    _ls.set(SOLE_OFF[0], SOLE_OFF[1], SOLE_OFF[2]).applyQuaternion(_lq).add(_la);
    _la.add(_lp.subVectors(sole, _ls));
  }
  placeBoot(_lh.copy(hip), _la);
  if (out) {
    out.hip.copy(_lh);
    out.knee.copy(_lk);
    out.ankle.copy(_la);
    out.sole.set(SOLE_OFF[0], SOLE_OFF[1], SOLE_OFF[2]).applyQuaternion(_lq).add(_la);
  }
}

// ---------------------------------------------------------------------------------------------
// Live simulation on Outpost + Executions + Gore + HumanoidAnimator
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
  const clearExecLegSpy = vi.fn();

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
  const gibbedChars = new Set<CharacterInstance>();
  const origGib = gore.gib.bind(gore);
  vi.spyOn(gore, 'gib').mockImplementation((char, center, force, dmg) => {
    gibbedChars.add(char);
    origGib(char, center, force, dmg);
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
    poseExecLeg: (_side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 }) => {
      solveExecLeg(hip, sole, pole, toe, out);
    },
    clearExecLeg: clearExecLegSpy,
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
      if (!gibbedChars.has(b.char)) {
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

  return {
    ctx, o, x, gore, gibbedChars, physics, player, hands, playedSounds, armSpatters, bloodDrips, clearExecLegSpy,
    spawnVictim, start, frame, now,
  };
}

describe('spearHand live simulation on Outpost + real Gore', () => {
  let saved: ActiveContract;
  let savedDoc: unknown;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
    savedDoc = (globalThis as { document?: unknown }).document;
    delete (globalThis as { document?: unknown }).document;
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
    if (savedDoc !== undefined) (globalThis as { document?: unknown }).document = savedDoc;
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: thrust, short hold, rip-push, daze, front kick, directed gib burst and cues`, async () => {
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

      let gibbedBeforeKick = false;
      let gibbedAfterKick = false;
      let doomedAt = NaN;
      let rewardedAt = NaN;

      const dt = 1 / 60;
      const totalFrames = Math.round(2.55 * 60);
      for (let i = 0; i < totalFrames; i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame(dt);
        expect(g.ctx.time.scale).toBe(scaleBefore);

        const t = g.now();
        const isGib = g.gibbedChars.has(s.e.char);
        if (Number.isNaN(doomedAt) && (s.e as { doomed?: boolean }).doomed) doomedAt = t;
        if (Number.isNaN(rewardedAt) && g.player.health > 60) rewardedAt = t;
        if (t > CONTACT + 0.05 && t < KICK - 0.05 && isGib) gibbedBeforeKick = true;
        if (t > KICK + 0.06 && isGib) gibbedAfterKick = true;
      }

      const m = spearHandMetrics;
      const L = SPEAR_HAND_LIMITS;

      // Player unhurt, no slow-mo, finished at LENGTH (2.4 s), leg cleared.
      expect(hurt).toBe(0);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 0.02);
      expect(ends[0]!).toBeLessThanOrEqual(LENGTH + 0.05);
      expect(g.clearExecLegSpy).toHaveBeenCalled();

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

      // 7a, 7c, 7d, 7e: hold depth, rip out in one move, let go, pushed off.
      expect(m.holdDepthMaxErrM).toBeLessThanOrEqual(L.holdDepthTolM);
      expect(m.ripDepthRose).toBe(false);
      expect(m.ripOutBy936).toBe(true);
      expect(m.letGoDist1000M).toBeGreaterThanOrEqual(L.letGoMin1000M);
      expect(m.letGoDist1060M).toBeGreaterThan(m.letGoDist1000M);
      expect(m.eyeToSternum1000M).toBeGreaterThanOrEqual(L.eyeToSternumMin1000M);

      // 11a–11e: look below level, level at 2360, sternum centred, eye height.
      expect(m.maxLookDown1000Deg).toBeLessThanOrEqual(L.lookDown1000MaxDeg);
      expect(m.maxLookDown1100Deg).toBeLessThanOrEqual(L.lookDown1100MaxDeg);
      expect(m.lookAt2360Deg).toBeLessThanOrEqual(L.lookAt2360MaxDeg);
      expect(m.dazeSternumMinX).toBeGreaterThanOrEqual(L.dazeSternumX[0]);
      expect(m.dazeSternumMaxX).toBeLessThanOrEqual(L.dazeSternumX[1]);
      expect(m.dazeSternumMinY).toBeGreaterThanOrEqual(L.dazeSternumY[0]);
      expect(m.dazeSternumMaxY).toBeLessThanOrEqual(L.dazeSternumY[1]);
      expect(m.minEyeHeight1000M).toBeGreaterThanOrEqual(L.eyeHeight1000MinM);

      // 12a–12p: step back, coil, step in, chamber, kick travel/speedup, full extension, contact, through, foot, screen, hip, roll.
      expect(m.stepBackM).toBeGreaterThanOrEqual(L.stepBackMinM);
      expect(m.coilMaxMoveM).toBeLessThan(L.coilMoveMaxM);
      expect(m.stepInM).toBeGreaterThanOrEqual(L.stepInMinM);
      expect(m.chamberKneeAboveHipM).toBeGreaterThanOrEqual(L.chamberKneeAboveHipMinM);
      expect(m.chamberThighDeg).toBeGreaterThanOrEqual(L.chamberThighMinDeg);
      expect(m.chamberKneeScreen[0]).toBeGreaterThanOrEqual(L.chamberKneeX[0]);
      expect(m.chamberKneeScreen[0]).toBeLessThanOrEqual(L.chamberKneeX[1]);
      expect(m.chamberKneeScreen[1]).toBeGreaterThanOrEqual(L.chamberKneeY[0]);
      expect(m.chamberKneeScreen[1]).toBeLessThanOrEqual(L.chamberKneeY[1]);
      expect(m.chamberKneeDeg).toBeGreaterThanOrEqual(L.chamberKneeDeg[0]);
      expect(m.chamberKneeDeg).toBeLessThanOrEqual(L.chamberKneeDeg[1]);
      expect(m.kickSoleTravelM).toBeGreaterThanOrEqual(L.kickSoleTravelMinM);
      expect(m.kickSoleMaxDevDeg).toBeLessThanOrEqual(L.kickSoleMaxDevDeg);
      expect(m.kickSpeedsMonotonic).toBe(true);
      expect(m.kickLastSpeedMs).toBeGreaterThanOrEqual(L.kickLastSpeedMinMs);
      expect(m.contactKneeDeg).toBeGreaterThanOrEqual(L.contactKneeMinDeg);
      expect(m.contactSoleErrCm).toBeLessThanOrEqual(L.contactSoleErrMaxCm);
      expect(m.contactSternumScreen[0]).toBeGreaterThanOrEqual(L.contactSternumX[0]);
      expect(m.contactSternumScreen[0]).toBeLessThanOrEqual(L.contactSternumX[1]);
      expect(m.contactSternumScreen[1]).toBeGreaterThanOrEqual(L.contactSternumY[0]);
      expect(m.contactSternumScreen[1]).toBeLessThanOrEqual(L.contactSternumY[1]);
      expect(Math.abs(m.throughPastK1M - L.throughPastK1M)).toBeLessThanOrEqual(L.throughPastK1TolM);
      expect(m.throughCameBack).toBe(false);
      expect(m.contactSoleLevelDeg).toBeLessThanOrEqual(L.contactSoleLevelMaxDeg);
      expect(m.contactSoleAcrossDeg).toBeLessThanOrEqual(L.contactSoleAcrossMaxDeg);
      expect(m.contactKneeScreen[0]).toBeGreaterThanOrEqual(L.contactKneeX[0]);
      expect(m.contactKneeScreen[0]).toBeLessThanOrEqual(L.contactKneeX[1]);
      expect(m.contactKneeScreen[1]).toBeGreaterThanOrEqual(L.contactKneeY[0]);
      expect(m.contactKneeScreen[1]).toBeLessThanOrEqual(L.contactKneeY[1]);
      expect(m.legHipMinDownPct).toBeGreaterThanOrEqual(L.legHipMinDownPct);
      expect(m.legRollChangeDeg).toBeLessThanOrEqual(L.legRollMaxDeg);

      // 14a–14f: directed gib burst & nothing left standing.
      expect(m.conePieces).toBeGreaterThanOrEqual(L.conePiecesMin);
      expect(m.coneLimbs).toBe(L.coneLimbsWhole);
      expect(m.coneSlowest).toBeGreaterThanOrEqual(L.coneSlowestMinMs);
      expect(m.coneWidest).toBeLessThanOrEqual(L.coneWidestMaxRad);
      expect(m.coneHeadingErrDeg).toBeLessThanOrEqual(L.coneHeadingMaxDeg);
      expect(m.nothingLeftStanding).toBe(true);
      expect(m.coneTrunk).toBe(L.coneTrunkPieces);

      // 16: gore before the kick.
      expect(m.holeOpened).toBe(true);
      expect(m.clearDiaM).toBeGreaterThanOrEqual(L.clearDiaMinM);
      expect(m.bleedingBack).toBe(true);
      expect(m.bleedingFront).toBe(true);
      expect(m.platesBurst).toBeGreaterThanOrEqual(1);
      expect(spurtSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(bleedSpy.mock.calls.length).toBe(2);
      expect(g.armSpatters.length).toBe(3);
      expect(g.armSpatters[0]!.blade).toBe(false);
      expect(g.armSpatters[1]!.blade).toBe(true);
      expect(g.armSpatters[2]!.blade).toBe(true);
      expect(g.bloodDrips.length).toBeGreaterThanOrEqual(10);
      expect((s.e.char as { cleaned?: boolean }).cleaned).toBe(true);

      // Fatal blow at CONTACT (0.44), gib kill at KICK (1.80).
      expect(doomedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(doomedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(rewardedAt).toBeGreaterThanOrEqual(CONTACT - 1e-6);
      expect(rewardedAt).toBeLessThanOrEqual(CONTACT + dt + 1e-4);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KICK - 1e-6);
      expect(kills[0]!.t).toBeLessThanOrEqual(KICK + dt + 1e-4);
      expect(gibbedBeforeKick).toBe(false);
      expect(gibbedAfterKick).toBe(true);

      // Key sounds from Section 10 fire within 1 frame of their scheduled cues.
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
      expectSound('exec_knife_rip', 0.86);
      expectSound('hit_punch', 0.89);
      expectSound('blood_spill', 0.92);
      expectSound('exec_spear_gurgle', 1.0);
      expectSound('player_footstep', 1.06);
      expectSound('player_footstep', 1.22);
      expectSound('player_footstep', 1.36);
      expectSound('player_footstep', 1.58);
      expectSound('kick_swing', 1.64);
      expectSound('kick_impact', 1.8);
      expectSound('stomp_crunch', 1.8);
      expectSound('stomp_sub', 1.8);
      expectSound('kick_kill', 1.8);

      spurtSpy.mockRestore();
      bleedSpy.mockRestore();
      g.gore.clear();
    });
  }

  it('aborts cleanly mid-kick and clears the execution leg', async () => {
    const g = await makeLiveHarness('trooper');
    const s = g.spawnVictim(false);
    for (let i = 0; i < 10; i++) g.frame();
    expect(g.start(s)).toBe(true);
    expect(g.x.metrics.id).toBe('spearHand');
    for (let i = 0; i < 102; i++) g.frame();
    expect(() => g.x.abort('test')).not.toThrow();
    expect(g.x.active).toBe(false);
    expect(g.clearExecLegSpy).toHaveBeenCalled();
    g.gore.clear();
  });
});

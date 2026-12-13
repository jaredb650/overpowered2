/**
 * The thousand cuts (scenes/katanaCuts.ts, katana plan section 7.5):
 * - Scene contract, times, planes, sounds (rising swing pitches + kill + shake + energy)
 * - Mandatory machine checks:
 *   1. victimStill: while alive (0..1.14), no trunk bone motionless (< 2 mm/frame) for > 0.15 s, AND precut pose reused (poseMoved <= 2 cm)
 *   2. Cut travel & 60 fps cutMetrics: every cut moves hand >= 0.25 m, tip >= 1.0 m, arc <= 0.04 s, edgeLead <= 15 deg,
 *      pause >= 0.28 s with tip < 0.05 m/s, Cut 6 vs Plane A planeErr <= 8 deg and <= 2 cm
 *   3. Wrist share: right wrist rotation < 30% of each cut's blade angle change on realHands()
 *   4. Lines match pieces: cutLine planes match real split planes (A, B, C, D stand; A, B, C kneel; E line only)
 *   5. armCheck: nothing over the limits on stand, kneel, warden, sniper
 * - Full Outpost integration on stand & kneel, steel & energy blade.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { KatanaSlice, poseMoved } from '../../../../gore/sliced';
import { makeCtx } from '../../../../sandbox/harness';
import { realHands, armCheck, stageStandIn } from '../armCheck';
import { cutMetrics, HIST_STRIDE, writeRow } from '../cutMetrics';
import { poseKatana } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import {
  bodyDir, checkScene, sampleCamera, topOf, victimPoint,
  type Body, type KatanaGrip, type KatanaTurn, type KillSpec, type PropId, type SceneApi, type SlicePlane, type V3, type VictimPoint,
} from '../scene';
import cuts, {
  BURST_START, CALL_SOUNDS, CUT_HIT_OFF, CUT_SWING, CUT_LEN, CUT_SPECS, DRAW, HOLD, KILL, KILL_HOLD, KILL_KNEEL, KILL_STAND,
  LENGTH, PART_AT, PLANE_A, PLANE_B, PLANE_C, PLANE_D, PLANE_E, PLANES_KNEEL, PLANES_STAND, PRECUT_AT, SHAKE_AT, SHOW,
  SHUDDER_AT, SPRAY_AT, SPRAY_LEAD, SPRAY_STEP, STOP, TURN_PLAIN, TURN_TURNED, WIND_END, WIND_START,
} from './katanaCuts';
import { SHAKE, SHAKE_CALL, SWING_PEAK, shakeDrawAt, shakeLength } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const TRUNK_BONES = [HB.hips, HB.spine, HB.chest, HB.neck, HB.head] as const;

function makeCharacter(type: EnemyId = 'trooper'): { char: CharacterInstance; anim: HumanoidAnimator } {
  const def = archetypeById(type);
  const rig = rigFor(def);
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((b, i) => {
    bones[i]!.position.set(...b.offset);
    (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!);
  });
  const severed = new Set<never>();
  const anim = new HumanoidAnimator(bones, rig, def, root, severed, () => false);
  const char = { archetype: type, rig, root, bones, severed, anim } as unknown as CharacterInstance;
  return { char, anim };
}

/**
 * Runs `katanaCuts` at 60 fps through `realHands()` and records katana history, per-cut guard/tip travel,
 * wrist-angle share, and pause tip speed.
 */
function runKinematics(body: Body, type: EnemyId = 'trooper') {
  const dt = 1 / 60;
  const hands = realHands();
  const framing = cuts.framing[body]!;
  const stage = stageStandIn(body, framing.dist, { type });
  const char = stage.char;
  const enemy = { alive: true, yaw: stage.yaw, position: char.root.position };
  const fov = cuts.fov ?? 78;
  const camera = new THREE.PerspectiveCamera(fov, 16 / 9);
  const viewCamera = new THREE.PerspectiveCamera(fov, 16 / 9);
  viewCamera.updateMatrixWorld(true);
  const toView = (w: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(w).applyMatrix4(camera.matrixWorldInverse);
  const dirToView = (d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(d).transformDirection(camera.matrixWorldInverse);
  const toWorld = (p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(p).applyMatrix4(camera.matrixWorld);

  const _k = new THREE.Vector3(), _kd = new THREE.Vector3(), _ke = new THREE.Vector3();
  const katana = {
    pose: (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn) => poseKatana(hands, guard, dir, edge, grip, turn),
    poseOn: (at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn) =>
      poseKatana(hands, toView(at, _k), dirToView(dir, _kd), dirToView(edge, _ke), grip, turn),
    clip: (m: number | null) => hands.clipBlade(m),
    trail: () => {}, blood: () => {}, beam: () => {},
    tip: (out: THREE.Vector3) => {
      const s = hands.prop('katana').sockets.tip!;
      s.updateWorldMatrix(true, false);
      return toWorld(out.setFromMatrixPosition(s.matrixWorld), out);
    },
  };
  const noop = () => {};
  const api = new Proxy({
    ctx: new Proxy({ render: { camera, viewCamera }, time: { dt, playerDt: dt, realDt: dt } }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : noop) }),
    enemy, char, body, energy: false, lane: null, limb: null, katana,
    point: (p: VictimPoint, out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    topOf: (p: VictimPoint, out: THREE.Vector3) => topOf(char, p, out),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(enemy.yaw, d, out),
    toView,
    hand: (side: 'L' | 'R') => (side === 'L' ? hands.L : hands.R),
    prop: (id: PropId) => hands.prop(id),
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : noop) }) as unknown as SceneApi;

  hands.own(true);
  cuts.hooks?.begin?.(api);

  const maxRows = Math.ceil(LENGTH / dt) + 5;
  const hist = new Float64Array(maxRows * HIST_STRIDE);
  let histN = 0;

  interface FrameSample {
    t: number;
    guardW: THREE.Vector3;
    tipW: THREE.Vector3;
    guardV: THREE.Vector3;
    tipV: THREE.Vector3;
    dirW: THREE.Vector3;
    wristVec: THREE.Vector3;
    hasKatana: boolean;
  }
  const samples: FrameSample[] = [];
  const camOff = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const aim = { yaw: 0, pitch: 0 };
  const _a = new THREE.Vector3();
  let prev = -1;
  let killed = false;
  let sliceAt = NaN;
  const slicePoint = new THREE.Vector3();
  const sliceNormal = new THREE.Vector3();

  for (let step = 0; step * dt <= LENGTH + 1e-6; step++) {
    const t = Math.min(step * dt, LENGTH);
    const k = Math.min(1, Math.max(0, t / 0.2));
    const ss = k * k * (3 - 2 * k);
    sampleCamera(cuts.camera, t, camOff);
    eye.set(0, 1.65 - (framing.drop + camOff.z) * ss, 0);
    if (!killed) {
      victimPoint(char, framing.aim, undefined, _a).sub(eye);
      aim.yaw = Math.atan2(-_a.x, -_a.z);
      aim.pitch = Math.atan2(_a.y, Math.hypot(_a.x, _a.z));
    }
    camera.position.copy(eye);
    camera.rotation.set(aim.pitch + camOff.y, aim.yaw + camOff.x, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    for (const p of cuts.props) if (p.t > prev && p.t <= t) hands.setProp(p.prop, p.hand, p.show, p.socket);
    if (!killed && t >= KILL) {
      killed = true;
      enemy.alive = false;
      sliceAt = t;
      victimPoint(char, PLANE_A.at, PLANE_A.off, slicePoint);
      bodyDir(enemy.yaw, PLANE_A.normal, sliceNormal).normalize();
      cuts.hooks?.killed?.(api);
    }
    const inTurn = (cuts.turns ?? []).some(w => t >= w.from && t <= w.to);
    hands.slideOnEnds(inTurn);
    cuts.hooks?.frame?.(api, t, dt);
    hands.solve(t);

    const hasKatana = hands.propShown('katana') && hands.prop('katana').root.visible;
    const guardW = new THREE.Vector3();
    const tipW = new THREE.Vector3();
    const guardV = new THREE.Vector3();
    const tipV = new THREE.Vector3();
    const dirW = new THREE.Vector3();
    const wristVec = new THREE.Vector3(0, 0, -1);
    if (hasKatana) {
      const model = hands.prop('katana');
      model.root.updateMatrixWorld(true);
      tipV.setFromMatrixPosition(model.sockets.tip!.matrixWorld);
      guardV.setFromMatrixPosition(model.sockets.guard!.matrixWorld);
      const monoV = new THREE.Vector3().setFromMatrixPosition(model.sockets.mono!.matrixWorld);
      const q = model.sockets.guard!.getWorldQuaternion(new THREE.Quaternion());
      const cq = camera.quaternion;
      toWorld(tipV, tipW);
      toWorld(guardV, guardW);
      const monoW = toWorld(monoV, new THREE.Vector3());
      const edgeW = new THREE.Vector3(0, -1, 0).applyQuaternion(q).applyQuaternion(cq);
      const flatW = new THREE.Vector3(1, 0, 0).applyQuaternion(q).applyQuaternion(cq);
      dirW.subVectors(tipW, guardW).normalize();
      writeRow(hist, histN++, t, tipW, monoW, edgeW, flatW, dirW, tipV);

      // Forearm axis expressed in the right wrist's local frame (exact same basis as wristOf / wristBend).
      const armR = hands.arm('R');
      wristVec
        .subVectors(armR.bones[3]!.position, armR.bones[1]!.position)
        .normalize()
        .applyQuaternion(armR.bones[3]!.quaternion.clone().invert());
    }
    samples.push({ t, guardW, tipW, guardV, tipV, dirW, wristVec, hasKatana });
    prev = t;
  }

  cuts.hooks?.end?.(api, false);
  hands.own(false);

  const metrics = cutMetrics(hist, histN, cuts.cuts!, {
    at: sliceAt,
    point: [slicePoint.x, slicePoint.y, slicePoint.z],
    normal: [sliceNormal.x, sliceNormal.y, sliceNormal.z],
  });

  // Per-cut guard travel, tip travel, blade angle change, and wrist rotation share.
  const perCut = cuts.cuts!.map((c) => {
    let guardTravel = 0;
    let tipTravel = 0;
    let bladeAngle = 0;
    let wristAngle = 0;
    let firstDir: THREE.Vector3 | null = null;
    let lastDir: THREE.Vector3 | null = null;
    let firstWristV: THREE.Vector3 | null = null;
    let lastWristV: THREE.Vector3 | null = null;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1]!, b = samples[i]!;
      if (!a.hasKatana || !b.hasKatana) continue;
      if (b.t <= c.from + 1e-6 || a.t >= c.to - 1e-6) continue;
      guardTravel += b.guardW.distanceTo(a.guardW);
      tipTravel += b.tipW.distanceTo(a.tipW);
      if (!firstDir) {
        firstDir = a.dirW.clone();
        firstWristV = a.wristVec.clone();
      }
      lastDir = b.dirW.clone();
      lastWristV = b.wristVec.clone();
      bladeAngle += deg(a.dirW.angleTo(b.dirW));
      wristAngle += deg(a.wristVec.angleTo(b.wristVec));
    }
    const netBladeDeg = firstDir && lastDir ? deg(firstDir.angleTo(lastDir)) : 0;
    const netWristDeg = firstWristV && lastWristV ? deg(firstWristV.angleTo(lastWristV)) : 0;
    const wristShare = bladeAngle > 1e-3 ? wristAngle / bladeAngle : 1;
    const netWristShare = netBladeDeg > 1e-3 ? netWristDeg / netBladeDeg : 1;
    return { guardTravel, tipTravel, bladeAngle, wristAngle, wristShare, netBladeDeg, netWristDeg, netWristShare };
  });

  // Longest stall during the reveal, counting tip speeds under 0.05 m/s.
  let pauseStill = 0;
  let pauseMaxSpeed = 0;
  let cur = 0;
  let holdMaxGuardZ = -Infinity;
  let holdMaxTipZ = -Infinity;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!;
    if (!a.hasKatana || !b.hasKatana) continue;
    if ((b.t >= WIND_END && b.t <= BURST_START) || (b.t >= STOP && b.t <= SHAKE_AT)) {
      holdMaxGuardZ = Math.max(holdMaxGuardZ, b.guardV.z);
      holdMaxTipZ = Math.max(holdMaxTipZ, b.tipV.z);
    }
    if (a.t < STOP + 1e-4 || b.t > SHAKE_AT - 1e-4) continue;
    const spd = b.tipW.distanceTo(a.tipW) / (b.t - a.t);
    pauseMaxSpeed = Math.max(pauseMaxSpeed, spd);
    if (spd < 0.05) {
      cur += b.t - a.t;
      pauseStill = Math.max(pauseStill, cur);
    } else {
      cur = 0;
    }
  }

  return { metrics, perCut, pauseStill, pauseMaxSpeed, holdMaxGuardZ, holdMaxTipZ };
}

// ---------------------------------------------------------------------------------------------
// 1. Contract, times, planes, sounds
// ---------------------------------------------------------------------------------------------

describe('katanaCuts: contract, timing, planes and sounds', () => {
  it('is registered as katanaCuts, for stand and kneel, katana only, with plan framing and times', () => {
    expect(SCENES.find(s => s.id === 'katanaCuts')).toBe(cuts);
    expect(cuts.placeholder).toBeFalsy();
    expect(cuts.bodies).toEqual(['stand', 'kneel']);
    expect(cuts.weapons).toEqual(['sword']);
    expect(cuts.blade).toBe(true);
    expect(cuts.fov).toBe(78);
    expect(cuts.framing.stand).toEqual({ dist: 1.15, aim: 'sternum', drop: 0 });
    expect(cuts.framing.kneel).toEqual({ dist: 0.95, aim: 'sternum', drop: 0.25 });
    expect(checkScene(cuts, sounds)).toEqual([]);
  });

  it('has the plan times, six 0.05 s cuts spaced every 0.08 s, 0.04 s wind-up hold, pause and shake', () => {
    expect(SHOW).toBe(0.18);
    expect(WIND_START).toBe(0.2);
    expect(WIND_END).toBe(0.32);
    expect(BURST_START).toBe(0.36);
    expect(BURST_START - WIND_END).toBeCloseTo(0.04, 9);
    expect(CUT_LEN).toBe(0.04);
    expect(CUT_HIT_OFF).toBe(0.025);
    expect(CUT_SPECS.map(c => c.hit)).toEqual([0.39, 0.455, 0.555, 0.622, 0.722, 0.79]);
    expect(STOP).toBeCloseTo(0.81, 9);
    expect(PRECUT_AT).toBe(0.86);
    expect(SHUDDER_AT).toBe(0.93);
    expect(KILL).toBe(1);
    // Held together 0.32 s; the lines spray from 1.02, one every 0.05 s (5 standing: 1.02 to 1.22), the pieces part at 1.32.
    expect(KILL_HOLD).toBe(0.32);
    expect(SPRAY_AT).toBeCloseTo(1.02, 9);
    expect(PART_AT).toBeCloseTo(1.32, 9);
    expect(SPRAY_LEAD).toBeGreaterThanOrEqual(0.2);
    expect(SPRAY_LEAD).toBeLessThanOrEqual(0.4);
    expect(SPRAY_AT + 4 * SPRAY_STEP).toBeLessThan(PART_AT - 0.05);
    // The shake waits for the parting to read: its sweep crosses the screen.
    expect(SHAKE_AT).toBeGreaterThanOrEqual(PART_AT + 0.1);
    expect(SHAKE_AT).toBe(1.44);
    expect(DRAW).toBe(1.9);
    expect(LENGTH).toBe(2.07);
    expect(LENGTH).toBeLessThanOrEqual(2.1);
    expect(cuts.killAt).toBe(KILL);
    expect(cuts.drawAt).toBe(DRAW);
    expect(cuts.length).toBe(LENGTH);
    expect(DRAW).toBeLessThanOrEqual(shakeDrawAt(SHAKE_AT) + 0.01);
    expect(LENGTH).toBeLessThanOrEqual(shakeLength(SHAKE_AT) + 0.01);
    expect(cuts.cuts).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      expect(cuts.cuts![i]!.to - cuts.cuts![i]!.from).toBeCloseTo(0.03, 6);
      expect(cuts.cuts![i]!.from).toBeLessThan(CUT_SPECS[i]!.hit);
      expect(cuts.cuts![i]!.to).toBeGreaterThan(CUT_SPECS[i]!.hit);
    }
    expect(cuts.cuts![0]!.noStop).toBe(true);
    expect(cuts.cuts![0]!.noWind).toBeFalsy();
    for (let i = 1; i < 5; i++) {
      expect(cuts.cuts![i]!.noWind).toBe(true);
      expect(cuts.cuts![i]!.noStop).toBe(true);
    }
    expect(cuts.cuts![5]!.noWind).toBe(true);
    expect(cuts.cuts![5]!.noStop).toBeFalsy();
    // No slow motion or fov punch.
    expect(cuts.cues.some(c => 'fov' in c)).toBe(false);
    // Right hand turns match the pause hold.
    expect(TURN_PLAIN).toEqual({ R: false });
    expect(TURN_TURNED).toEqual({ R: true });
    expect(HOLD).toEqual({ R: true });
  });

  it('lines match pieces: red lines lie on real split planes A, B, C, D (stand) / A, B, C (kneel); E is line only', () => {
    expect(PLANE_A).toEqual({ at: 'sternum', normal: [0.8, -0.6, 0] });
    expect(PLANE_B).toEqual({ at: 'belly', normal: [0, 1, 0] });
    expect(PLANE_C).toEqual({ at: 'sternum', normal: [0.8, 0.6, 0] });
    expect(PLANE_D).toEqual({ at: 'hips', off: [0, -0.22, 0], normal: [0, 1, 0] });
    expect(PLANE_E).toEqual({ at: 'collar', normal: [0, 1, 0] });

    expect(PLANES_STAND).toEqual([PLANE_A, PLANE_C, PLANE_B, PLANE_D]);
    expect(PLANES_KNEEL).toEqual([PLANE_A, PLANE_C, PLANE_B]);
    expect(KILL_STAND.slice).toBe(PLANE_A);
    expect(KILL_STAND.more).toEqual([PLANE_C, PLANE_B, PLANE_D]);
    expect(KILL_KNEEL.slice).toBe(PLANE_A);
    expect(KILL_KNEEL.more).toEqual([PLANE_C, PLANE_B]);
    // E is never in precut or kill.
    expect(PLANES_STAND).not.toContain(PLANE_E);
    expect(PLANES_KNEEL).not.toContain(PLANE_E);
    expect(KILL_STAND.more).not.toContain(PLANE_E);
    expect(KILL_KNEEL.more).not.toContain(PLANE_E);
    // Held as the multi-slash holds its pieces: E sprays as a line with the cut planes, but is not cut.
    for (const k of [KILL_STAND, KILL_KNEEL]) {
      expect(k.hold).toBe(KILL_HOLD);
      expect(k.spray).toEqual({ lead: SPRAY_LEAD, step: SPRAY_STEP, lines: [PLANE_E] });
    }

    // Every real split plane has a cutLine drawn on the exact same SlicePlane reference.
    const standLines = CUT_SPECS.filter(c => c.line).map(c => c.plane);
    const kneelLines = CUT_SPECS.filter(c => c.line && !c.lineStandOnly).map(c => c.plane);
    for (const p of PLANES_STAND) expect(standLines).toContain(p);
    for (const p of PLANES_KNEEL) expect(kneelLines).toContain(p);
    expect(standLines).toContain(PLANE_E);
    expect(kneelLines).toContain(PLANE_E);
    expect(kneelLines).not.toContain(PLANE_D);
    // Cut 6 repeats Plane A with no duplicate line.
    expect(CUT_SPECS[5]!.plane).toBe(PLANE_A);
    expect(CUT_SPECS[5]!.line).toBe(false);
  });

  it('sounds: all catalog ids, the katana\'s own set, rising swing pitches peaking on each cut, kill and shake cues present', () => {
    for (const c of cuts.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    // Only the katana's own sounds (and blood/foley): none of the old general ones.
    const old = ['sword_swing', 'flesh_slice', 'gib_squelch', 'lance_plasma'];
    for (const id of [...CALL_SOUNDS, ...cuts.cues.flatMap(c => ('sound' in c ? [c.sound] : []))]) expect(old, id).not.toContain(id);
    expect(CUT_SPECS.map(c => c.pitch)).toEqual([1.15, 1.22, 1.3, 1.38, 1.46, 1.55]);
    // One katana light swing per cut, at its pitch, starting early by the swing's (pitched) time to its peak.
    const swingCuesList = cuts.cues.filter((c): c is Extract<typeof c, { sound: string }> => 'sound' in c && c.sound === CUT_SWING);
    expect(swingCuesList.map(c => c.pitch)).toEqual(CUT_SPECS.map(c => c.pitch));
    for (const [i, c] of swingCuesList.entries()) {
      const spec = CUT_SPECS[i]!;
      expect(c.t).toBeCloseTo(spec.hit - SWING_PEAK.katana_swing_light / spec.pitch, 3);
      expect(c.t).toBeLessThan(spec.hit);
    }
    // Cues stay in time order.
    for (let i = 1; i < cuts.cues.length; i++) expect(cuts.cues[i]!.t).toBeGreaterThanOrEqual(cuts.cues[i - 1]!.t);
    // Strictly rising pitches.
    for (let i = 1; i < CUT_SPECS.length; i++) {
      expect(CUT_SPECS[i]!.pitch).toBeGreaterThan(CUT_SPECS[i - 1]!.pitch);
    }
    // Left hand stays open and low on the left, drops out at shake.
    expect(cuts.left.some(k => 'view' in k.at && k.at.view[0] === -0.22 && k.at.view[1] === -0.2 && k.at.view[2] === -0.36 && k.pose === HANDS.open)).toBe(true);
    // Every victim key has flare 0 and never overwrites drop.
    for (const k of cuts.victim) {
      expect(k.shape.flare).toBe(0);
      expect(k.shape.drop).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Mandatory machine checks: victimStill + precut pose reuse
// ---------------------------------------------------------------------------------------------

describe('katanaCuts: victimStill and precut pose tolerance', () => {
  for (const body of ['stand', 'kneel'] as const) {
    it(`${body}: no trunk bone motionless (< 2 mm/frame) for > 0.15 s while alive, and precut pose at 0.86 is within 2 cm at 1.00`, () => {
      const { char, anim } = makeCharacter('trooper');
      const dt = 1 / 60;
      const base = postureShape(body === 'kneel' ? 'kneel' : 'stand');
      const shape: PostureShape = { ...base };
      // Settle into initial body posture before tap.
      anim.scriptPosture(shape, 100, false);
      for (let i = 0; i < 30; i++) anim.update(dt, 0);

      let keyIdx = -1;
      const prevPos = TRUNK_BONES.map(() => new THREE.Vector3());
      const curPos = new THREE.Vector3();
      const stillStreak = TRUNK_BONES.map(() => 0);
      const maxStill = TRUNK_BONES.map(() => 0);
      let poseAtPrecut: Float32Array | null = null;
      let movedAtKill = NaN;

      for (let step = 0; step * dt <= KILL + 1e-6; step++) {
        const t = step * dt;
        let nextIdx = -1;
        for (let j = 0; j < cuts.victim.length; j++) if (cuts.victim[j]!.t <= t) nextIdx = j;
        if (nextIdx !== keyIdx) {
          keyIdx = nextIdx;
          Object.assign(shape, base);
          if (keyIdx >= 0) Object.assign(shape, cuts.victim[keyIdx]!.shape);
          anim.scriptPosture(shape, keyIdx >= 0 ? cuts.victim[keyIdx]!.rate : undefined, false);
        }
        anim.update(dt, 0);
        char.root.updateMatrixWorld(true);

        if (poseAtPrecut === null && t >= PRECUT_AT - 1e-6) {
          poseAtPrecut = new Float32Array(char.bones.length * 16);
          for (let b = 0; b < char.bones.length; b++) char.bones[b]!.matrixWorld.toArray(poseAtPrecut, b * 16);
        }
        if (t >= KILL - dt * 0.5 && poseAtPrecut) {
          movedAtKill = poseMoved(char, poseAtPrecut);
        }

        if (step > 0) {
          for (let b = 0; b < TRUNK_BONES.length; b++) {
            curPos.setFromMatrixPosition(char.bones[TRUNK_BONES[b]!]!.matrixWorld);
            const d = curPos.distanceTo(prevPos[b]!);
            if (d < 0.002) {
              stillStreak[b]! += dt;
              maxStill[b] = Math.max(maxStill[b]!, stillStreak[b]!);
            } else {
              stillStreak[b] = 0;
            }
            prevPos[b]!.copy(curPos);
          }
        } else {
          for (let b = 0; b < TRUNK_BONES.length; b++) {
            prevPos[b]!.setFromMatrixPosition(char.bones[TRUNK_BONES[b]!]!.matrixWorld);
          }
        }
      }

      const worstStill = Math.max(...maxStill);
      expect(worstStill, `${body} trunk still streaks: ${maxStill.map(x => x.toFixed(3)).join(', ')}`).toBeLessThanOrEqual(0.15);
      expect(movedAtKill, `${body} poseMoved from 0.86 precut to 1.00 kill`).toBeLessThanOrEqual(KatanaSlice.poseSlack);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// 3. Mandatory machine checks: cut travel, wrist share, 60 fps cutMetrics, armCheck
// ---------------------------------------------------------------------------------------------

describe('katanaCuts: cut travel, wrist share, cutMetrics and armCheck', () => {
  for (const body of ['stand', 'kneel'] as const) {
    it(`${body}: all six contacts still read at 30 Hz`, () => {
      const report = armCheck(cuts, body, { dt: 1 / 30 });
      expect(report.over).toEqual([]);
      expect(report.cuts).toHaveLength(6);
      for (const arc of report.cuts) expect(arc.tip).toBeGreaterThan(1);
    });

    it(`${body}: spreads each edge change across the recovery without flipping the wrist`, () => {
      const report = armCheck(cuts, body, { dt: 1 / 240 });
      for (let i = 1; i < CUT_SPECS.length; i++) {
        const start = CUT_SPECS[i - 1]!.to, end = CUT_SPECS[i]!.from;
        const turn = report.rows.filter(row => row.t > start && row.t < end);
        expect(turn.length).toBeGreaterThanOrEqual(6);
        expect(Math.max(...turn.map(row => row.R.wrist))).toBeLessThan(40);
        // A two-millisecond turn jumped the entire distance in one sample.
        const distances = turn.slice(1).map((row, j) => {
          const prev = turn[j]!.R;
          return Math.hypot(row.R.x - prev.x, row.R.y - prev.y, row.R.depth - prev.depth);
        });
        expect(Math.max(...distances)).toBeLessThan(distances.reduce((a, b) => a + b, 0) * 0.5);
      }
    });

    it(`${body}: every cut moves guard >= 0.25 m and tip >= 1.0 m, wrist share < 30%, controlled settle through the reveal, planeErr <= 8 deg / 2 cm`, () => {
      const r = runKinematics(body);
      const diag = `leads=[${r.metrics.leads.map(x => x.toFixed(1)).join(',')}] secs=[${r.metrics.cutTip.map(x => x.secs.toFixed(3)).join(',')}] ws=[${r.perCut.map(x => (x.wristShare * 100).toFixed(1) + '%').join(',')}] nws=[${r.perCut.map(x => (x.netWristShare * 100).toFixed(1) + '%').join(',')}] plane=${r.metrics.planeErr?.deg.toFixed(1)}deg/${r.metrics.planeErr?.cm.toFixed(1)}cm`;
      expect(r.metrics.edgeLead, `${body}: ${diag}`).toBeLessThanOrEqual(15);
      for (let i = 0; i < 6; i++) {
        const c = r.perCut[i]!;
        expect(c.guardTravel, `${body} cut ${i + 1} guard travel`).toBeGreaterThanOrEqual(0.25);
        expect(c.tipTravel, `${body} cut ${i + 1} tip travel`).toBeGreaterThanOrEqual(1.0);
        expect(r.metrics.cutTip[i]!.metres, `${body} cut ${i + 1} cutTip metres`).toBeGreaterThanOrEqual(1.0);
        // Adjacent swings now flow into each other, so speed alone cannot delimit them.
        const spec = CUT_SPECS[i]!;
        expect(spec.to - spec.from).toBeCloseTo(CUT_LEN, 6);
        expect(r.metrics.leads[i]!, `${body} cut ${i + 1} edgeLead`).toBeLessThanOrEqual(15);
        expect(c.wristShare, `${body} cut ${i + 1} wrist share (${(c.wristShare * 100).toFixed(1)}%) — ${diag}`).toBeLessThan(0.3);
        expect(c.netWristShare, `${body} cut ${i + 1} net wrist share (${(c.netWristShare * 100).toFixed(1)}%) — ${diag}`).toBeLessThan(0.3);
      }
      expect(r.metrics.windup[0]!.dist).toBeGreaterThanOrEqual(0.5);
      expect(r.metrics.windup[0]!.still).toBeGreaterThanOrEqual(0.03);
      expect(r.metrics.stop[5]!.secs).toBeLessThanOrEqual(0.05);
      expect(r.metrics.stop[5]!.still).toBeLessThan(0.15);
      expect(r.pauseStill).toBeLessThan(0.15);
      expect(r.pauseMaxSpeed).toBeGreaterThan(0.25);
      expect(r.pauseMaxSpeed).toBeLessThan(1.4);
      expect(r.holdMaxGuardZ, `${body} hold/pause guard z`).toBeLessThanOrEqual(-0.22);
      expect(r.holdMaxTipZ, `${body} hold/pause tip z`).toBeLessThanOrEqual(-0.22);
      expect(r.metrics.planeErr).not.toBeNull();
      expect(r.metrics.planeErr!.deg).toBeLessThanOrEqual(8);
      expect(r.metrics.planeErr!.cm).toBeLessThanOrEqual(2);
    });
  }

  for (const [body, type] of [['stand', 'trooper'], ['kneel', 'trooper'], ['stand', 'warden'], ['stand', 'sniper']] as const) {
    it(`armCheck passes with nothing over the limits on ${body} (${type})`, () => {
      const rep = armCheck(cuts, body, { type });
      expect(rep.over).toEqual([]);
      expect(rep.roll).toBeLessThanOrEqual(5);
      for (const c of rep.cuts) {
        expect(c.lead).toBeLessThanOrEqual(15);
        expect(c.hands).toBeGreaterThanOrEqual(0.25);
        expect(c.tip).toBeGreaterThanOrEqual(1.0);
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------
// 4. Full scene on the real Outpost (stand & kneel x steel & energy)
// ---------------------------------------------------------------------------------------------

function game(energy: boolean) {
  const ctx = makeCtx() as Ctx;
  const log: { t: number; what: string; pitch?: number }[] = [];
  let started = 0;
  const note = (what: string, pitch?: number) => log.push({ t: ctx.time.playerElapsed - started, what, pitch });
  (ctx as { audio: unknown }).audio = {
    play: vi.fn((id: string, opts?: { pitch?: number }) => { note(id, opts?.pitch); }),
    playOneOf: vi.fn(),
    startLoop: vi.fn(() => null),
    playVoice: vi.fn((_c: unknown, line: string) => { note(`voice:${line}`); }),
    stopVoice: vi.fn(),
  };
  (ctx as { fx: unknown }).fx = {
    bloodHit: vi.fn(() => note('fx.bloodHit')),
    bloodSpray: vi.fn(),
    sparks: vi.fn(() => note('fx.sparks')),
    slash: vi.fn(() => note('fx.slash')),
    impact: vi.fn(), muzzle: vi.fn(), explosion: vi.fn(), shellCasing: vi.fn(),
  };
  (ctx as { camera: unknown }).camera = {
    addTrauma: vi.fn((a: number) => note(`camera.addTrauma(${a})`)),
    kick: vi.fn((p: number, y: number) => note(`camera.kick(${p},${y})`)),
    recoil: vi.fn(),
  };
  const slices: { point: THREE.Vector3; normal: THREE.Vector3; d: DamageInfo }[] = [];
  const precuts: { count: number; normals: THREE.Vector3[]; spray: boolean }[] = [];
  const cutLines: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [];
  const gore = {
    update: vi.fn(), clear: vi.fn(), reset: vi.fn(),
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null),
    knockdown: vi.fn(() => false), downed: vi.fn(() => null), downedPose: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
    headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(),
    owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true),
    slice: vi.fn((_c: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, d: DamageInfo) => {
      slices.push({ point: point.clone(), normal: normal.clone(), d });
    }),
    precut: vi.fn((_c: CharacterInstance, planes: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[], opts?: DamageInfo['sliceOpts']) => {
      precuts.push({ count: planes.length, normals: planes.map(p => p.normal.clone()), spray: opts?.spray !== undefined });
      note(`gore.precut(${planes.length})`);
    }),
    cutLine: vi.fn((_c: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3) => {
      cutLines.push({ point: point.clone(), normal: normal.clone() });
      note('gore.cutLine');
    }),
    flickLine: vi.fn(() => note('gore.flickLine')),
    bellyTear: vi.fn(), throatSpray: vi.fn(),
  };
  (ctx as { gore: unknown }).gore = gore;
  (ctx as { characters: unknown }).characters = {
    spawn: (type: EnemyId) => {
      const def = archetypeById(type);
      const rig = rigFor(def);
      const root = new THREE.Group();
      new THREE.Scene().add(root);
      const bones = rig.bones.map(() => new THREE.Bone());
      rig.bones.forEach((b, i) => {
        bones[i]!.position.set(...b.offset);
        (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!);
      });
      root.updateMatrixWorld(true);
      return {
        archetype: type, rig, root, bones, severed: new Set(),
        hitboxes: [], weaponSocket: new THREE.Group(),
        anim: {
          flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
          update: vi.fn(), setLocomotion: vi.fn(), trigger: vi.fn(), setAim: vi.fn(),
          setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
          setWeapon: vi.fn(), setShield: vi.fn(), setAirborne: vi.fn(), setHurt: vi.fn(),
          getUp: vi.fn(), disarm: vi.fn(), breakShield: vi.fn(), reset: vi.fn(),
          worldOf: () => new THREE.Vector3(),
        },
        hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(),
        isFractured: () => false, release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
        syncHitboxes: vi.fn(), setBodyVisible: vi.fn(),
        attachProp: (boneIdx: number, prop: THREE.Object3D) => bones[boneIdx]!.add(prop),
      };
    },
    release: vi.fn(),
    update: vi.fn(),
  };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  (ctx as { physics: unknown }).physics = physics;
  const player = {
    position: new THREE.Vector3(0, 0, 6),
    eye: new THREE.Vector3(0, 1.62, 6),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0,
    health: 100, maxHealth: 100, armor: 0, armorCap: 100,
    alive: true, state: 'ground', grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false,
    parked: false, grace: 0, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const props: string[] = [];
  const katanaLog: string[] = [];
  let shown = false;
  const socketStub = new THREE.Object3D();
  const model = {
    root: new THREE.Group(),
    sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripR: socketStub, gripRturn: socketStub, gripLturn: socketStub },
    parts: {},
  };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean, socket?: string) => {
      if (id === 'katana' && show !== shown) props.push(`${id}:${hand}:${show}:${socket ?? ''}`);
      if (id === 'katana') shown = show;
    },
    slideGrip: vi.fn(), placeProp: vi.fn(), gripTarget: vi.fn(), setHand: vi.fn(), solve: vi.fn(), slideOnEnds: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : undefined),
    setKatana: (o: { energy: boolean }) => katanaLog.push(`energy:${o.energy}`),
    clipBlade: (m: number | null) => { if (m !== null) katanaLog.push('clip'); },
    trail: (on: boolean) => katanaLog.push(`trail:${on}`),
    bladeBlood: (a: number) => katanaLog.push(`blood:${a}`),
    beam: (a: number) => katanaLog.push(`beam:${a}`),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = { current: 'sword', fitted: new Set(energy ? ['swordEnergy'] : []), setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  // The game offers the katana's scenes only with registry KATANA_EXECUTIONS on; this test plays its own scene either way.
  x.scenes = SCENES;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = (surrendered: boolean) => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaCuts');
  };
  return { ctx, o, x, player, hands, props, katanaLog, log, slices, precuts, cutLines, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('katanaCuts on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    for (const energy of [false, true]) {
      const who = `${surrendered ? 'kneeling' : 'standing'}, ${energy ? 'energy blade' : 'steel'}`;
      it(`${who}: six cuts with rising swing pitches, precut at 0.86, one held many-plane kill at 1.00 spraying its lines, parting at 1.32, blood shake, free at 2.07`, () => {
        const g = game(energy);
        const s = g.man(surrendered);
        g.run(0.3);
        const kills: { t: number; k: KillEvent; yaw: number }[] = [];
        const ends: number[] = [];
        let hurt = 0;
        g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k, yaw: k.enemy.yaw }));
        g.ctx.events.on('execution:end', () => ends.push(g.now()));
        g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
        const scale = g.ctx.time.scale;

        expect(g.start(s)).toBe(true);
        expect(g.x.metrics.id).toBe('katanaCuts');
        for (let i = 0; i < Math.round((LENGTH + 0.4) * 60); i++) {
          g.player.takeDamage({ amount: 10 });
          g.frame();
          expect(g.ctx.time.scale).toBe(scale);
        }

        expect(hurt).toBe(0);
        expect(kills).toHaveLength(1);
        expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
        expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
        const d = kills[0]!.k.damage;
        expect(d.source).toBe('execute_katanaCuts');
        expect(d.type).toBe('slash');
        expect(d.region).toBe('chest');
        expect(d.vaporize === true).toBe(energy);

        // Precut at 0.86 and multi-plane kill at 1.00: 4 planes standing, 3 kneeling, worked out and held for the spray.
        const wantPlanes = surrendered ? 3 : 4;
        expect(g.precuts).toHaveLength(1);
        expect(g.precuts[0]!.count).toBe(wantPlanes);
        expect(g.precuts[0]!.spray).toBe(true);
        expect(g.slices).toHaveLength(1);
        const opts = g.slices[0]!.d.sliceOpts!;
        expect((opts.more ?? []).length).toBe(wantPlanes - 1);
        expect(opts.hold).toBe(KILL_HOLD);
        expect(opts.spray?.lead).toBe(SPRAY_LEAD);
        expect(opts.spray?.step).toBe(SPRAY_STEP);
        // E, the collar line, goes to gore as a line that sprays and is not cut: level, through his collar.
        expect(opts.spray?.lines).toHaveLength(1);
        expect(Math.abs(opts.spray!.lines![0]!.normal.y)).toBeGreaterThan(0.99);
        expect(opts.spray!.lines![0]!.point.y).toBeGreaterThan(g.slices[0]!.point.y);
        // Cut lines: 5 on stand (A, B, E, C, D), 4 on kneel (A, B, E, C).
        expect(g.cutLines).toHaveLength(surrendered ? 4 : 5);

        // All 6 katana light swings play during the burst with rising pitch.
        const swings = g.log.filter(l => l.what === 'katana_swing_light' && l.t < SHAKE_AT);
        expect(swings).toHaveLength(6);
        expect(swings.map(x => x.pitch)).toEqual([1.15, 1.22, 1.3, 1.38, 1.46, 1.55]);
        expect(g.log.some(l => ['sword_swing', 'flesh_slice', 'gib_squelch', 'lance_plasma'].includes(l.what))).toBe(false);

        // Steel vs energy sounds and FX.
        if (energy) {
          expect(g.log.filter(l => l.what === 'katana_energy_sear').length).toBeGreaterThanOrEqual(8);
          // The lines' sizzle as they spark, and the parting's.
          expect(g.log.some(l => l.what === 'katana_energy_sear' && Math.abs(l.t - SPRAY_AT) < 0.02)).toBe(true);
          expect(g.log.some(l => l.what === 'katana_energy_sear' && Math.abs(l.t - PART_AT) < 0.02)).toBe(true);
          expect(g.log.filter(l => l.what === 'katana_energy_swing' && l.t < SHAKE_AT)).toHaveLength(6);
          expect(g.log.filter(l => l.what === 'fx.sparks').length).toBeGreaterThanOrEqual(7);
          expect(g.log.some(l => ['katana_flesh_hit', 'blood_drip', 'katana_slice_kill', 'katana_exec_blood_shake'].includes(l.what) || l.what === 'fx.bloodHit')).toBe(false);
          expect(g.katanaLog).not.toContain('blood:1');
        } else {
          expect(g.log.filter(l => l.what === 'katana_flesh_hit')).toHaveLength(6);
          expect(g.log.some(l => l.what.startsWith('katana_energy'))).toBe(false);
          expect(g.log.filter(l => l.what === 'fx.bloodHit' && l.t < KILL)).toHaveLength(6);
          expect(g.log.filter(l => l.what === 'blood_drip').length).toBeGreaterThanOrEqual(3); // 2 pause drips + shake drip
          expect(g.log.filter(l => l.what === 'katana_slice_kill')).toHaveLength(1);
          // Heard as the pieces part, after the lines' spray, not as he is cut.
          expect(g.log.find(l => l.what === 'katana_slice_kill')!.t).toBeGreaterThanOrEqual(PART_AT - 1e-6);
          expect(g.log.some(l => l.what === 'katana_exec_blood_shake')).toBe(true);
          expect(g.log.some(l => l.what === 'fx.sparks')).toBe(false);
        }

        // Shake flick line fires once.
        expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
        expect(g.log.some(l => l.what === `camera.kick(0.008,0.006)` || l.what === SHAKE_CALL.cast)).toBe(true);
        expect(g.props).toEqual(['katana:R:true:gripR', 'katana:R:false:']);
        expect(g.katanaLog).toContain('trail:true');
        expect(g.katanaLog[g.katanaLog.length - 1]).toBe('trail:false');
        expect(ends).toHaveLength(1);
        expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
        expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
        expect(g.player.parked).toBe(false);
        expect(g.hands.owns).toBe(false);
      });
    }
  }
});

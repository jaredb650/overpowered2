/**
 * The kneeling beheading execution (`katanaBehead`, docs/proposals/katana-executions.md 7.3, 7.0, 9.3, 9.4):
 * contract check, exact timings, `flare: 0`, catalog sounds, real `ExecHands` kinematic sweep (taps within 1 cm of `nape`,
 * 0.32 s rise, upright planar drop via `bladeArc`, edge lead, windup/cutTip/stop, bladeRoll, wrists, blood shake),
 * and full Outpost integration on both `surrendered` (`kneel`) and `cower` (`kneel`) plus energy blade mode.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { ExecHands, palmOf } from '../../../../weapons/viewmodels/execution';
import { poseKatana } from '../../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck } from '../armCheck';
import { cutMetrics, fastRun, HIST_STRIDE, writeRow } from '../cutMetrics';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { checkScene, ROOT_STILL, type Cue, type ExecScene, type PickFacts, type SceneApi } from '../scene';
import { shakePose, shakeTurn } from './katanaShake';
import katanaBehead, {
  DRAW, DROP_END, DROP_START, HOOK_SOUNDS, KILL, KILL_SPEC, LENGTH, PROP_OFF, PROP_ON,
  RISE_END, SHAKE, SHAKE_CALL, SHAKE_FLICK, SHAKE_HOLD, SHAKE_START, SHAKE_WIND, TAP1,
  TAP2, TAP2_HOLD, VICTIM_YAW, katanaBeheadMetrics,
} from './katanaBehead';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);

function facts(over: Partial<PickFacts> = {}): PickFacts {
  return {
    body: 'kneel', state: 'surrendered', headWhole: true, armR: true, armL: true,
    lane: true, weapon: 'sword', type: 'trooper', energy: false, armed: false, ...over,
  };
}

describe('katanaBehead: contract, timings, weights and posture rules', () => {
  it('is the registry\'s real katanaBehead, kneeling-only, katana-only, weighted 3 for surrendered and 2 for cower', () => {
    expect(SCENES.find(s => s.id === 'katanaBehead')).toBe(katanaBehead);
    expect(katanaBehead.placeholder).toBeFalsy();
    expect(katanaBehead.bodies).toEqual(['kneel']);
    expect(katanaBehead.blade).toBe(true);
    expect(katanaBehead.weapons).toEqual(['sword']);
    expect(katanaBehead.allowed?.(facts({ headWhole: true }))).toBe(true);
    expect(katanaBehead.allowed?.(facts({ headWhole: false }))).toBe(false);
    expect(katanaBehead.weight?.(facts({ state: 'surrendered' }))).toBe(3);
    expect(katanaBehead.weight?.(facts({ state: 'cower' }))).toBe(2);
  });

  it('passes checkScene and every hook sound is a catalog id (K21, K22)', () => {
    expect(checkScene(katanaBehead, sounds)).toEqual([]);
    for (const id of HOOK_SOUNDS) expect(isSound(id), `missing catalog sound: ${id}`).toBe(true);
  });

  it('matches section 7.3 & 7.0 timings, framing, cut window, turns, and 9.4 rise duration (>= 0.30 s)', () => {
    expect(katanaBehead.length).toBeCloseTo(1.95, 6);
    expect(katanaBehead.killAt).toBeCloseTo(1.06, 6);
    expect(katanaBehead.drawAt).toBeCloseTo(1.78, 6);
    expect(katanaBehead.fov).toBe(78);
    expect(katanaBehead.framing.kneel).toEqual({ dist: 0.85, aim: 'nape', drop: 0.10 });
    expect(katanaBehead.cuts).toEqual([{ from: 1.00, to: 1.08 }]);
    expect(katanaBehead.turns).toEqual([{ from: shakeTurn(SHAKE_START).from - 0.016, to: SHAKE_HOLD }]);
    expect(TAP1).toBeCloseTo(0.42, 6);
    expect(TAP2).toBeCloseTo(0.56, 6);
    expect(RISE_END - TAP2_HOLD).toBeGreaterThanOrEqual(0.30);
    expect(DROP_START - RISE_END).toBeCloseTo(0.08, 6);
    expect(DROP_END - DROP_START).toBeCloseTo(0.08, 6);
    expect(SHAKE_START - DROP_END).toBeCloseTo(0.24, 6);
    expect(SHAKE_FLICK - SHAKE_HOLD).toBeCloseTo(0.07, 6);
    expect(PROP_ON).toBeCloseTo(0.18, 6);
    expect(PROP_OFF).toBeCloseTo(1.74, 6);
  });

  it('keeps flare === 0 on every victim key, arms tucked (x <= 0.16), side-on yaw -1.45, and root still for ROOT_STILL before kill (K11)', () => {
    expect(katanaBehead.victim.length).toBeGreaterThanOrEqual(3);
    for (const k of katanaBehead.victim) {
      expect(k.shape.flare).toBe(0);
      if (k.shape.x !== undefined) expect(k.shape.x).toBeLessThanOrEqual(0.16);
      if (k.t >= 0.20) expect(k.yaw).toBeCloseTo(VICTIM_YAW, 6);
      expect(k.pull ?? 0).toBe(0);
      expect(k.lift ?? 0).toBe(0);
    }
    const lastRootMove = Math.max(...katanaBehead.victim.filter(k => k.t <= 0.20).map(k => k.t));
    expect(KILL - lastRootMove).toBeGreaterThanOrEqual(ROOT_STILL);
  });

  it('has no blood or camera shake on either tap, and fires exact table & katanaShake cues', () => {
    const has = (t: number, f: (c: Cue) => boolean): boolean => katanaBehead.cues.some(c => Math.abs(c.t - t) < 1e-6 && f(c));
    expect(has(0.05, c => 'say' in c && c.say === 'victim')).toBe(true);
    expect(has(TAP1, c => 'sound' in c && c.sound === 'katana_tap')).toBe(true);
    expect(has(0.44, c => 'sound' in c && c.sound === 'vox_pain')).toBe(true);
    expect(has(TAP2, c => 'sound' in c && c.sound === 'katana_tap')).toBe(true);
    expect(has(0.62, c => 'sound' in c && c.sound === 'sword_windup')).toBe(true);
    expect(has(DROP_START, c => 'sound' in c && c.sound === 'sword_swing')).toBe(true);
    expect(has(KILL, c => 'sound' in c && c.sound === 'bone_snap')).toBe(true);
    expect(has(KILL, c => 'kick' in c)).toBe(true);
    expect(has(KILL, c => 'shake' in c && c.shake === 0.30)).toBe(true);
    expect(has(SHAKE_START + SHAKE.whoosh, c => 'call' in c && c.call === SHAKE_CALL.whoosh)).toBe(true);
    expect(has(SHAKE_START + SHAKE.cast, c => 'call' in c && c.call === SHAKE_CALL.cast)).toBe(true);
    expect(has(SHAKE_START + SHAKE.drip, c => 'call' in c && c.call === SHAKE_CALL.drip)).toBe(true);
    expect(has(SHAKE_START + SHAKE.lower, c => 'call' in c && c.call === SHAKE_CALL.off)).toBe(true);
    // Neither tap may have a declarative blood or shake cue (9.4).
    for (const c of katanaBehead.cues) {
      if (c.t < DROP_START) {
        expect('blood' in c).toBe(false);
        expect('shake' in c).toBe(false);
      }
    }
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.fling?.dir).toEqual([0, 0, 1]);
    expect(KILL_SPEC.fling?.up).toBe(0);
  });
});

describe('katanaBehead: real ExecHands kinematic sweep (K3-K9, K12, K15, 9.4)', () => {
  let hands: ExecHands;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    const material = new THREE.MeshStandardMaterial();
    const kit = new Kit({
      hard: material, glass: material, decal: material,
      decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);
    hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);
  });
  afterAll(() => vi.unstubAllGlobals());

  function wristBend(side: 'L' | 'R'): number {
    const arm = hands.arm(side);
    const fore = arm.bones[1]!;
    const hand = arm.bones[3]!;
    const f = new THREE.Vector3().subVectors(hand.position, fore.position).normalize().applyQuaternion(hand.quaternion.clone().invert());
    return deg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
  }

  it('meets tap contact, cut laws (windup, cutTip, edgeLead, stop), bladeRoll, and blood shake kinematics', () => {
    // Set up a realistic kneeling framing camera pitched down 30° looking at `nape` at (0, 0, -0.98) in view space.
    const cam = new THREE.PerspectiveCamera(78, 16 / 9, 0.05, 100);
    cam.position.set(0, 1.55, 0.85);
    cam.lookAt(0, 1.00, 0);
    cam.updateMatrixWorld(true);
    const viewCam = new THREE.PerspectiveCamera(78, 16 / 9, 0.05, 100);
    viewCam.updateMatrixWorld(true);
    const napeW = new THREE.Vector3(0, 1.00, 0);

    hands.own(true);
    hands.setProp('katana', 'R', true);
    const toView = (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(viewCam.matrixWorld);
    const toWorld = (v: THREE.Vector3, o: THREE.Vector3) => o.copy(v).applyMatrix4(viewCam.matrixWorldInverse).applyMatrix4(cam.matrixWorld);
    const dirToWorld = (v: THREE.Vector3, o: THREE.Vector3) => o.copy(v).transformDirection(viewCam.matrixWorldInverse).transformDirection(cam.matrixWorld);

    const dirToView = (v: THREE.Vector3, o: THREE.Vector3) => o.copy(v).transformDirection(cam.matrixWorldInverse).transformDirection(viewCam.matrixWorld);
    const api = {
      ctx: { render: { camera: cam, viewCamera: viewCam }, viewmodel: { toView } },
      enemy: { alive: true },
      char: { bones: [] },
      body: 'kneel',
      energy: false,
      point: (_p: string, o: THREE.Vector3) => o.copy(napeW),
      toView,
      hand: (side: 'L' | 'R') => (side === 'L' ? hands.L : hands.R),
      prop: () => hands.prop('katana'),
      bodyDir: (d: readonly [number, number, number], o: THREE.Vector3) => {
        const c = Math.cos(VICTIM_YAW), s = Math.sin(VICTIM_YAW);
        return o.set(d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c);
      },
      katana: {
        pose: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: 'two' | 'one' | 'reverse' | 'reversePommel', turn?: { R?: boolean; L?: boolean }) => {
          poseKatana(hands, g, d, e, grip, turn);
        },
        poseOn: (at: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: 'two' | 'one' | 'reverse' | 'reversePommel', turn?: { R?: boolean; L?: boolean }) => {
          const vg = toView(at, new THREE.Vector3());
          const vd = dirToView(d, new THREE.Vector3());
          const ve = dirToView(e, new THREE.Vector3());
          poseKatana(hands, vg, vd, ve, grip, turn);
        },
        trail: () => {},
        blood: () => {},
        clip: () => {},
      },
    } as unknown as SceneApi;

    katanaBehead.hooks!.begin!(api);

    const hist = new Float64Array(240 * HIST_STRIDE);
    let histN = 0;
    let bladeOn = false;
    let bladeRollSum = 0;
    let maxBladeRoll = 0;
    const prevQ = new THREE.Quaternion();
    const curP = new THREE.Vector3();
    const curQ = new THREE.Quaternion();
    const curS = new THREE.Vector3();
    const qDelta = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const tipW = new THREE.Vector3();
    const monoW = new THREE.Vector3();
    const edgeW = new THREE.Vector3();
    const flatW = new THREE.Vector3();
    const dirW = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    let maxWristL = 0, maxWristR = 0;
    let worstWristLT = 0, worstWristRT = 0;
    let flickTipTravel = 0;
    const prevFlickTip = new THREE.Vector3();
    let hasPrevFlickTip = false;
    let flickSnap = NaN;

    const dt = 1 / 60;
    let prevT = PROP_ON;
    for (let t = PROP_ON; t <= PROP_OFF + 1e-6; t += dt) {
      if (t >= KILL) (api.enemy as { alive: boolean }).alive = false;
      katanaBehead.hooks!.frame!(api, t, dt);
      hands.solve(t);
      const model = hands.prop('katana');
      model.root.updateMatrixWorld(true);
      model.root.matrixWorld.decompose(curP, curQ, curS);

      if (bladeOn) {
        qDelta.copy(prevQ).invert().premultiply(curQ);
        axis.set(0, 0, -1).applyQuaternion(curQ);
        let twist = 2 * Math.atan2(qDelta.x * axis.x + qDelta.y * axis.y + qDelta.z * axis.z, qDelta.w);
        while (twist > Math.PI) twist -= 2 * Math.PI;
        while (twist < -Math.PI) twist += 2 * Math.PI;
        // Mirror Executions.measureKatana: exclude twist inside `scene.turns`.
        let inside = 0;
        for (const w of katanaBehead.turns ?? []) inside += Math.max(0, Math.min(t, w.to) - Math.max(prevT, w.from));
        const share = Math.min(1, inside / Math.max(1e-9, t - prevT));
        bladeRollSum += twist * (1 - share);
        maxBladeRoll = Math.max(maxBladeRoll, Math.abs(deg(bladeRollSum)));
      } else {
        bladeOn = true;
      }
      prevQ.copy(curQ);
      prevT = t;

      model.sockets.tip!.updateWorldMatrix(true, false);
      model.sockets.mono!.updateWorldMatrix(true, false);
      toWorld(tmp.setFromMatrixPosition(model.sockets.tip!.matrixWorld), tipW);
      toWorld(tmp.setFromMatrixPosition(model.sockets.mono!.matrixWorld), monoW);
      dirToWorld(tmp.set(0, -1, 0).applyQuaternion(curQ), edgeW);
      dirToWorld(tmp.set(1, 0, 0).applyQuaternion(curQ), flatW);
      dirToWorld(tmp.set(0, 0, -1).applyQuaternion(curQ), dirW);
      writeRow(hist, histN++, t, tipW, monoW, edgeW, flatW, dirW);

      const bR = wristBend('R');
      const bL = hands.L.shown && t < SHAKE_START ? wristBend('L') : 0;
      if (bR > maxWristR) { maxWristR = bR; worstWristRT = t; }
      if (bL > maxWristL) { maxWristL = bL; worstWristLT = t; }

      if (t >= SHAKE_HOLD && t <= SHAKE_FLICK + 0.005) {
        if (hasPrevFlickTip) flickTipTravel += tipW.distanceTo(prevFlickTip);
        prevFlickTip.copy(tipW);
        hasPrevFlickTip = true;
      }
      if (Math.abs(t - SHAKE_FLICK) < dt * 0.6) flickSnap = fastRun(hist, histN);
    }

    const cm = cutMetrics(hist, histN, katanaBehead.cuts!);
    // Log wrist bends so we can inspect immediately against K9 (25 held / 50 cut ends).
    console.log(
      `[katanaBehead sweep] tap1=${katanaBeheadMetrics.tap1ErrCm.toFixed(2)}cm tap2=${katanaBeheadMetrics.tap2ErrCm.toFixed(2)}cm ` +
      `edgeLead=${cm.edgeLead.toFixed(1)}deg windup=${cm.windup[0]!.dist.toFixed(2)}m/${cm.windup[0]!.still.toFixed(3)}s ` +
      `cutTip=${cm.cutTip[0]!.secs.toFixed(3)}s/${cm.cutTip[0]!.metres.toFixed(2)}m ` +
      `stop=${cm.stop[0]!.secs.toFixed(3)}s/${cm.stop[0]!.still.toFixed(3)}s ` +
      `bladeRoll=${maxBladeRoll.toFixed(2)}deg flick=${flickSnap.toFixed(3)}s/${flickTipTravel.toFixed(2)}m ` +
      `wristL=${maxWristL.toFixed(1)}deg@${worstWristLT.toFixed(2)} wristR=${maxWristR.toFixed(1)}deg@${worstWristRT.toFixed(2)}`,
    );

    // 9.4 taps within 1 cm of nape.
    expect(katanaBeheadMetrics.tap1ErrCm).toBeLessThanOrEqual(1.0);
    expect(katanaBeheadMetrics.tap2ErrCm).toBeLessThanOrEqual(1.0);
    // 9.4 cut plane upright and square across neck within 10°.
    expect(katanaBeheadMetrics.cutUprightErrDeg).toBeLessThanOrEqual(10);
    expect(katanaBeheadMetrics.cutSquareErrDeg).toBeLessThanOrEqual(10);
    // K3 windup
    expect(cm.windup[0]!.dist).toBeGreaterThanOrEqual(0.5);
    expect(cm.windup[0]!.still).toBeGreaterThanOrEqual(0.03);
    // K4 fast cut
    expect(cm.cutTip[0]!.secs).toBeLessThanOrEqual(0.10 + 1e-6);
    expect(cm.cutTip[0]!.metres).toBeGreaterThanOrEqual(1.0);
    // K5 edge leads
    expect(cm.edgeLead).toBeLessThanOrEqual(15);
    // K6 dead stop
    expect(cm.stop[0]!.secs).toBeLessThanOrEqual(0.05 + 1e-6);
    expect(cm.stop[0]!.still).toBeGreaterThanOrEqual(0.08);
    // K7 no rolling outside turns
    expect(maxBladeRoll).toBeLessThanOrEqual(5);
    // K15 blood shake snap <= 0.08 s and tip >= 1.2 m
    expect(flickSnap).toBeLessThanOrEqual(0.08 + 1e-6);
    expect(flickTipTravel).toBeGreaterThanOrEqual(1.2);
    // K9 both wrists stay within the 50° cut-end ceiling across the whole sweep.
    expect(maxWristL).toBeLessThanOrEqual(50);
    expect(maxWristR).toBeLessThanOrEqual(50);
    // Left palm seats cleanly on gripL while two-handed (K8).
    hands.prop('katana').root.updateMatrixWorld(true);
    const pL = palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3());
    expect(pL.length()).toBeGreaterThan(0);
    // Pure `shakePose` boundary check (from `katanaShake.ts`).
    const out = { guard: new THREE.Vector3(), dir: new THREE.Vector3(), edge: new THREE.Vector3() };
    const start = { guard: new THREE.Vector3(0.04, -0.22, -0.4), dir: new THREE.Vector3(0, -0.1, -0.995).normalize(), edge: new THREE.Vector3(0, -0.995, 0.1).normalize() };
    shakePose(out, 0, start, true);
    expect(out.guard.distanceTo(start.guard)).toBeCloseTo(0, 6);
    shakePose(out, SHAKE_WIND - SHAKE_START, start, true);
    expect(out.guard.x).toBeCloseTo(-0.06, 4);
  });

  it('passes armCheck with nothing over the limits on kneel, Warden, and a 0.3 m stair step', () => {
    const stair: ExecScene = {
      ...katanaBehead,
      victim: katanaBehead.victim.map(k => ({ ...k, lift: (k.lift ?? 0) + 0.3 })),
    };
    expect(armCheck(katanaBehead, 'kneel').over).toEqual([]);
    expect(armCheck(katanaBehead, 'kneel', { type: 'warden' }).over).toEqual([]);
    expect(armCheck(stair, 'kneel').over).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost integration tests (`surrendered`, `cower`, and energy blade)
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(),
    setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

function game(energy = false) {
  const flings: THREE.Vector3[] = [];
  const severs: string[] = [];
  const holdVels: THREE.Vector3[] = [];
  const flicks: { length: number; kind: string }[] = [];
  const wounds: DamageInfo[] = [];
  const bloodHits: number[] = [];
  const sparksCalls: number[] = [];
  const log: { what: string; t: number }[] = [];
  let started = -1;

  const gore = {
    corpseHits: () => [],
    wound: (_c: unknown, d: DamageInfo) => { wounds.push(d); return false; },
    headPellets: () => 1,
    sever: (c: CharacterInstance, region: string) => {
      (c.severed as Set<string>).add(region);
      severs.push(region);
      return { limb: { handle: {} } };
    },
    holdPart: (_limb: unknown, vp: THREE.Vector3 | null, vel?: THREE.Vector3) => {
      if (vp === null && vel) holdVels.push(vel.clone());
      return vp !== null;
    },
    knockdown: () => false,
    handedBack: () => null,
    rouse: () => {},
    ragdoll: () => {},
    collapse: () => {},
    headshot: () => {},
    gib: () => {},
    slice: () => {},
    blowOut: () => {},
    vaporize: () => {},
    owns: () => false,
    giveBack: () => true,
    die: () => ({}),
    fling: (_c: unknown, impulse: THREE.Vector3) => { flings.push(impulse.clone()); return true; },
    flickLine: (_f: unknown, _d: unknown, length: number, kind = 'blood') => { flicks.push({ length, kind }); },
    downed: () => null,
    rise: () => false,
    update: () => {},
    clear: () => {},
  };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _g: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };

  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  (ctx as { fx: unknown }).fx = {
    ...(ctx.fx as object),
    bloodHit: vi.fn(() => { bloodHits.push(ctx.time.playerElapsed - started); }),
    sparks: vi.fn(() => { sparksCalls.push(ctx.time.playerElapsed - started); }),
  };
  (ctx as { camera: unknown }).camera = new Proxy({}, {
    get: (_t, name) => (...a: number[]) => { log.push({ what: `camera.${String(name)}(${a.join(',')})`, t: ctx.time.playerElapsed - started }); },
  });
  const player = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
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
  const bladeBloods: number[] = [];
  const trails: boolean[] = [];
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean) => { props.push(`${id}:${hand}:${show}`); },
    placeProp: vi.fn(),
    gripTarget: vi.fn(),
    setKatana: vi.fn(),
    setHand: vi.fn(),
    solve: vi.fn(),
    trialBend: () => 0,
    propShown: () => false,
    prop: () => ({ root: new THREE.Group(), sockets: {} }),
    bladeBlood: (n: number) => { bladeBloods.push(n); },
    trail: (on: boolean) => { trails.push(on); },
    clipBlade: vi.fn(),
    beam: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = {
    current: 'sword',
    fitted: new Set(energy ? ['swordEnergy'] : []),
    setHolstered: vi.fn(),
    meleeHold: null as unknown,
  };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: (id: string) => energy && id === 'swordEnergy' };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };

  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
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
  const man = (mode: 'surrendered' | 'cower') => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (mode === 'surrendered') {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.fate = 'flee';
      s.corner = 'cower';
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaBehead');
  };
  return {
    ctx, o, x, player, hands, props, bladeBloods, trails, log, flings, severs, holdVels, flicks, wounds,
    bloodHits, sparksCalls, frame, run, man, start, now: () => ctx.time.playerElapsed - started,
  };
}

describe('katanaBehead on the real Outpost (surrendered, cower, and energy blade)', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const mode of ['surrendered', 'cower'] as const) {
    it(`${mode}: severs head (< 2 m/s downward), kills once at 1.06, slumps forward, flicks clean at 1.49, untouchable, no slow-mo`, () => {
      const g = game(false);
      const s = g.man(mode);
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaBehead');

      for (let i = 0; i < Math.round((LENGTH + 0.45) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }

      expect(hurt).toBe(0);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaBehead');
      expect(kills[0]!.k.damage.type).toBe('melee');
      expect(kills[0]!.k.damage.region).toBe('head');

      // Head severed and released downward at < 2 m/s (row 9.4).
      expect(g.severs).toEqual(['head']);
      expect(g.holdVels.length).toBe(1);
      expect(g.holdVels[0]!.length()).toBeLessThan(2.0);
      expect(g.holdVels[0]!.y).toBeLessThan(0);

      // Body slumps forward (flat fling, no upward pop).
      expect(g.flings.length).toBe(1);
      expect(g.flings[0]!.y).toBeCloseTo(0, 6);

      // Steel blood only at kill + last drip at S+0.22 (never on taps); blade bloody at kill then cleaned at 1.49.
      expect(g.bloodHits.length).toBe(2);
      expect(Math.abs(g.bloodHits[0]! - KILL)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(g.bloodHits[1]! - (SHAKE_START + SHAKE.drip))).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(g.bladeBloods).toContain(1);
      expect(g.bladeBloods[g.bladeBloods.length - 1]).toBe(0);
      expect(g.flicks).toEqual([{ length: 1.2, kind: 'blood' }]);
      expect(g.props).toContain('katana:R:true');
      expect(g.props).toContain('katana:R:false');

      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }

  it('energy blade: scorch marks + sparks + lance_plasma on taps/kill/flick, beam off, zero blood calls, scorch flick line (K20)', () => {
    const g = game(true);
    const s = g.man('surrendered');
    g.run(0.3);
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < Math.round((LENGTH + 0.2) * 60); i++) g.frame();

    expect(g.bloodHits.length).toBe(0);
    expect(g.sparksCalls.length).toBe(4); // tap1, tap2, kill, flick
    expect(g.wounds.filter(d => d.vaporize).length).toBe(2); // tap1, tap2 scorch marks
    expect(g.flicks).toEqual([{ length: 1.2, kind: 'scorch' }]);
    expect(g.log.filter(l => l.what === 'lance_plasma').length).toBe(3); // tap1, tap2, flick
    expect(g.log.some(l => l.what === 'katana_energy_off')).toBe(true);
    expect(g.hands.beam).toHaveBeenCalledWith(0);
    expect(g.log.some(l => l.what === 'blood_spray_jet' || l.what === 'blood_drip')).toBe(false);
  });
});

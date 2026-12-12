/**
 * Gut and rip (`scenes/katanaSkewer.ts`): its times and tracks against the contract, pure blade geometry (stab load
 * back to right hip, exact belly contact at `IN = 0.42`, elliptical-cylinder skin clip while inside, ~135 deg CCW
 * twist from edge-right through edge-up to edge-up-left while sawing lower stomach, diagonal rip up-left through chest
 * and right shoulder trap in one plane, organic recoil-settle), both hands on the real arms across Trooper, Warden,
 * and Sniper (`armCheck`), steel vs energy blade hooks (K20), `tearOpen` ~25 cm lower-stomach opening, and the full
 * scene on the real Outpost (`gore.tearOpen` before `gore.slice` kill at 0.86, `flickLine`, no slow-mo, untouchable).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { newTearPlan, tearPlan } from '../../../../gore/katana';
import { makeCtx } from '../../../../sandbox/harness';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { ExecHands, inView, palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladePose, poseKatana, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck } from '../armCheck';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { REACH, bodyDir, checkScene, sampleCamera, victimPoint, type SceneApi, type V3 } from '../scene';
import gutRip, {
  BELLY_PLANE_OFF, CALL_SOUNDS, CHEST, COIL_HOLD, DRAW, GORE_RIP_OPTS, HOLD, IN, KILL, LEFT_FROM, LEFT_ON, LENGTH,
  LINE, MONO_ALONG, PARAMS, PRE_CUT, REGIP_FROM, REGIP_TO, RIP_END, RIP_START, SHAKE_AT, SHOW, SLICE, STAND_DIST,
  SWING_NORMAL, TEAR_AT, TEAR_FROM_OFF, TEAR_TO_OFF, THRUST, THRUST_END, THRUST_PULL, TIP_ALONG, TRAIL_OFF, TRAP_OFF,
  TURN_RIP, TURN_STAB, TWIST_END, TWIST_REGIP, TWIST_START, UNCLIP, WIND, WIND_GAP, clipAt, gutRipFrame, gutRipPose,
} from './katanaSkewer';
import { SHAKE, SHAKE_CALL, SWING_PEAK, shakeDrawAt, shakeLength } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const rad = THREE.MathUtils.degToRad;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const tip = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, TIP_ALONG);
const mono = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, MONO_ALONG);

// ---------------------------------------------------------------------------------------------
// The numbers & scene contract
// ---------------------------------------------------------------------------------------------

describe('gut and rip: its numbers', () => {
  it('is the registry\'s katanaSkewer, real, for stand only, with the katana only', () => {
    expect(SCENES.find(s => s.id === 'katanaSkewer')).toBe(gutRip);
    expect(gutRip.placeholder).toBeFalsy();
    expect(gutRip.bodies).toEqual(['stand']);
    expect(gutRip.weapons).toEqual(['sword']);
    expect(gutRip.blade).toBe(true);
    expect(gutRip.fov).toBe(76);
    expect(gutRip.framing.stand).toEqual({ dist: STAND_DIST, aim: 'sternum', drop: 0 });
  });

  it('keeps the scene contract (K22)', () => {
    expect(checkScene(gutRip, sounds)).toEqual([]);
  });

  it('times match the approved gut-and-rip beat sheet, staged precut, and shake hand-off', () => {
    expect(SHOW).toBe(0.18);
    expect(WIND).toBe(0.34);
    expect(THRUST).toBe(0.38);
    expect(THRUST - WIND).toBeGreaterThanOrEqual(0.03);
    expect(THRUST - WIND).toBeLessThanOrEqual(0.06);
    expect(IN).toBe(0.42);
    expect(THRUST_END).toBe(0.46);
    expect(TWIST_START).toBe(0.56);
    expect(TEAR_AT).toBe(0.66);
    expect(TWIST_END).toBe(0.72);
    expect(PRE_CUT).toBe(TWIST_END);
    expect(KILL - PRE_CUT).toBeGreaterThanOrEqual(4 / 60);
    expect(REGIP_FROM).toBeGreaterThan(TWIST_START);
    expect(REGIP_TO).toBeLessThan(TWIST_END);
    expect(REGIP_TO - REGIP_FROM).toBeGreaterThanOrEqual(3 / 60);
    expect(COIL_HOLD).toBe(0.76);
    expect(RIP_START).toBe(0.80);
    expect(CHEST).toBe(0.835);
    expect(KILL).toBe(0.86);
    expect(UNCLIP).toBe(0.875);
    expect(RIP_END).toBe(0.90);
    expect(TRAIL_OFF).toBe(0.98);
    expect(SHAKE_AT).toBe(1.10);
    expect(DRAW).toBeCloseTo(1.60, 9);
    expect(LENGTH).toBeCloseTo(1.75, 9);
    expect(gutRip.killAt).toBe(KILL);
    expect(gutRip.drawAt).toBe(shakeDrawAt(SHAKE_AT));
    expect(gutRip.length).toBe(shakeLength(SHAKE_AT));
    expect(gutRip.length).toBeLessThanOrEqual(2.0);
    // Cut 0 is a thrust; Cut 1 is the rising diagonal rip out through his right shoulder.
    expect(gutRip.cuts).toEqual([
      { from: THRUST, to: THRUST_END, thrust: true, tip: 0.30, noStop: true },
      { from: RIP_START, to: RIP_END, tip: 1.0 },
    ]);
    // Two intentional blade twists: belly twist-and-saw, and the blood shake's turn.
    expect(gutRip.turns).toHaveLength(2);
    expect(gutRip.turns![0]!.from).toBe(TWIST_START);
    expect(gutRip.turns![0]!.to).toBeGreaterThanOrEqual(TWIST_END);
    expect(gutRip.turns![1]!.from).toBe(SHAKE_AT);
    expect(gutRip.turns![1]!.to).toBeLessThan(SHAKE_AT + SHAKE.snap);
  });

  it('diagonal slice kill from belly button up-left through right shoulder trap with banana-peel hinge (default slow fold) & reveal, plus ~25 cm lower-stomach tearOpen', () => {
    const k = gutRip.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.at).toBe('sternum');
    expect(k.slice).toEqual(SLICE);
    expect(k.hold).toBe(GORE_RIP_OPTS.hold);
    expect(k.hinge).toEqual(GORE_RIP_OPTS.hinge);
    // Uses the peel engine's slower default spin (0.9 + motor), not the old fast spin: 2.8.
    expect((GORE_RIP_OPTS.hinge as { spin?: number }).spin).toBeUndefined();
    expect(k.reveal).toBe(true);
    // LINE goes up (+Y) and to his right / screen-left (-X).
    expect(LINE[0]).toBeLessThan(-0.4);
    expect(LINE[1]).toBeGreaterThan(0.8);
    expect(TRAP_OFF[0]).toBeLessThan(-0.15);
    expect(TRAP_OFF[1]).toBeGreaterThan(0.05);
    // Lower-stomach tear span on a Trooper is ~25 cm (0.22..0.32 m).
    const rig = rigFor(archetypeById('trooper'));
    const root = new THREE.Group();
    const bones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      bones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
    });
    root.updateMatrixWorld(true);
    const char = { rig, root, bones } as unknown as CharacterInstance;
    const a = victimPoint(char, 'belly', TEAR_FROM_OFF, new THREE.Vector3());
    const b = victimPoint(char, 'belly', TEAR_TO_OFF, new THREE.Vector3());
    const mid = victimPoint(char, 'belly', [0, 0, -0.13], new THREE.Vector3());
    const plan = tearPlan(a, b, mid, 1, newTearPlan());
    expect(a.distanceTo(b)).toBeCloseTo(0.26, 2);
    expect(plan.half * 2).toBeGreaterThanOrEqual(0.22);
    expect(plan.half * 2).toBeLessThanOrEqual(0.32);
  });

  it('every sound is a catalog id (K21) and all wet sounds stay inside hook calls (K20)', () => {
    for (const c of gutRip.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    const wet = new Set([
      'katana_flesh_hit', 'flesh_slosh', 'katana_exec_stab_twist', 'flesh_tear',
      'exec_bleed_gush', 'gib_squelch', 'katana_slice_half', 'bone_snap', 'blood_spray_jet', 'organ_splat', 'limb_thud',
    ]);
    // The thrust peaks as the blade goes in (IN), the rip's heavy swing as it comes out through him (KILL).
    const at = (id: string) => gutRip.cues.find(c => 'sound' in c && c.sound === id)?.t ?? NaN;
    expect(at('katana_stab')).toBe(+(IN - SWING_PEAK.katana_stab).toFixed(3));
    expect(at('katana_swing_heavy')).toBe(+(KILL - SWING_PEAK.katana_swing_heavy).toFixed(3));
    expect(gutRip.cues.filter(c => 'call' in c && c.call === SHAKE_CALL.energySwing).map(c => c.t)).toEqual([at('katana_stab'), at('katana_swing_heavy')]);
    for (const c of gutRip.cues) {
      if ('sound' in c) expect(wet.has(c.sound), `wet sound ${c.sound} in static cue`).toBe(false);
    }
    expect(gutRip.cues.find(c => 'say' in c)).toEqual({ t: 0.05, say: 'victim' });
    expect(gutRip.contact).toEqual({ t: IN, at: 'belly', prop: 'katana', socket: 'tip' });
  });

  it('his pose: flare 0 on every key, smooth lowering without flare, doubles over at IN, settles before PRE_CUT (K11)', () => {
    for (const k of gutRip.victim) {
      expect(k.shape.flare).toBe(0);
      expect(k.shape.hands).toBe(1);
      expect(k.shape.x!).toBeLessThanOrEqual(0.16);
      expect(k.t).toBeLessThanOrEqual(PRE_CUT);
    }
    const atIn = gutRip.victim.find(k => k.t === IN)!;
    expect(atIn.pull).toBe(THRUST_PULL);
    expect(atIn.shape.bend).toBeGreaterThanOrEqual(0.25);
    const atTear = gutRip.victim.find(k => k.t === TEAR_AT)!;
    expect(atTear.shape.head).toBeLessThan(0);
    // Settled before PRE_CUT so staged peel precut passes every pose check.
    const last = gutRip.victim[gutRip.victim.length - 1]!;
    expect(last.t).toBeLessThan(PRE_CUT);
    expect(last.shape.claw ?? 0).toBe(0);
    expect(last.shape.tremble ?? 0).toBeLessThanOrEqual(0.25);
  });

  it('camera coils down-right for stab load, lunges into thrust, coils right for rip, rises up-left with rip, returns level at shake', () => {
    const c = new THREE.Vector3();
    expect(sampleCamera(gutRip.camera, 0.20, c).length()).toBe(0);
    // Coiled down & right during stab load hold.
    const load = sampleCamera(gutRip.camera, WIND, new THREE.Vector3());
    expect(load.z).toBeGreaterThan(0.05);
    expect(load.x).toBeLessThan(-0.04);
    for (let t = WIND; t <= THRUST; t += 0.01) {
      expect(sampleCamera(gutRip.camera, t, c).distanceTo(load)).toBeLessThan(1e-9);
    }
    // Coiled low-right before rip.
    const coil = sampleCamera(gutRip.camera, RIP_START, new THREE.Vector3());
    expect(coil.z).toBeGreaterThan(0.08);
    expect(coil.x).toBeLessThan(-0.05);
    // Rises up-left with the diagonal rip.
    const end = sampleCamera(gutRip.camera, RIP_END, new THREE.Vector3());
    expect(end.z).toBeLessThan(0);
    expect(end.x).toBeGreaterThan(0.05);
    expect(end.y).toBeGreaterThan(0.08);
    // Level for the blood shake.
    for (const t of [SHAKE_AT, LENGTH]) expect(sampleCamera(gutRip.camera, t, c).length()).toBe(0);
    for (const k of gutRip.camera) expect(k.free ?? 0).toBe(0);
  });

  it('locks left hand on gripLturn throughout and transitions right hand cleanly at TWIST_REGIP', () => {
    expect(TURN_STAB).toEqual({ R: true, L: true });
    expect(TURN_RIP).toEqual({ R: false, L: true });
    expect(HOLD).toEqual({ R: false, L: true });
    expect(TWIST_REGIP).toBeGreaterThan(TWIST_START);
    expect(TWIST_REGIP).toBeLessThan(TWIST_END);
    expect(LEFT_FROM).toBe(SHOW);
    expect(LEFT_ON).toBeLessThan(WIND);
    expect(gutRip.props).toEqual([
      { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' },
      { t: SHAKE_AT + SHAKE.hide, prop: 'katana', hand: 'R', show: false },
    ]);
    expect(gutRip.left.filter(k => 'grip' in k.at).every(k => (k.at as { socket: string }).socket === 'gripLturn')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Pure blade geometry: load, thrust, skin clip, 135 deg CCW twist & saw, diagonal rip
// ---------------------------------------------------------------------------------------------

function worldAt(t: number, aim: { yaw: number; pitch: number }) {
  const cam = sampleCamera(gutRip.camera, t, new THREE.Vector3());
  const eye = V(0, 1.62 - cam.z, 0);
  const pullU = t <= THRUST ? 0 : t >= IN ? 1 : (t - THRUST) / (IN - THRUST);
  const zVictim = -STAND_DIST + THRUST_PULL * pullU;
  const sternum = V(0, 1.38, zVictim + 0.14);
  const belly = V(0, 1.07, zVictim + 0.13);
  const spine = V(0, 1.07, zVictim);
  const P = sternum.clone().add(V(...SLICE.off!));
  const E = sternum.clone().add(V(...BELLY_PLANE_OFF));
  const T = sternum.clone().add(V(...TRAP_OFF));
  if (t < KILL) {
    const b = sternum.clone().sub(eye);
    aim.yaw = Math.atan2(-b.x, -b.z);
    aim.pitch = Math.atan2(b.y, Math.hypot(b.x, b.z));
  }
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(aim.pitch + cam.y, aim.yaw + cam.x, 0, 'YXZ'));
  const inv = q.clone().invert();
  const f = gutRipFrame();
  f.B.copy(belly).sub(eye).applyQuaternion(inv);
  f.S.copy(spine).sub(eye).applyQuaternion(inv);
  f.P.copy(P).sub(eye).applyQuaternion(inv);
  f.E.copy(E).sub(eye).applyQuaternion(inv);
  f.T.copy(T).sub(eye).applyQuaternion(inv);
  f.N.set(...SWING_NORMAL).applyQuaternion(inv).normalize();
  f.F.set(0, 0, 1).applyQuaternion(inv).normalize();
  f.L.set(1, 0, 0).applyQuaternion(inv).normalize();
  f.U.set(0, 1, 0).applyQuaternion(inv).normalize();
  f.scale = 1;
  return {
    f,
    toWorld: (p: THREE.Vector3) => p.clone().applyQuaternion(q).add(eye),
    dirToWorld: (d: THREE.Vector3) => d.clone().applyQuaternion(q),
  };
}

describe('gut and rip: blade geometry', () => {
  it('loads the stab back to right hip, thrusts straight into belly at IN, twists ~135 deg CCW through edge-up, and rips diagonally up-left through right trap', () => {
    const out = bladePose();
    const aim = { yaw: 0, pitch: 0 };

    // Load pulls the guard back toward the right hip from SHOW (0.18) to WIND (0.34), never touching him early.
    const wShow = worldAt(SHOW, aim);
    gutRipPose(out, SHOW, wShow.f);
    expect(clipAt(out, wShow.f)).toBeNull();
    const gShow = wShow.toWorld(out.guard);
    const wWind = worldAt(WIND, aim);
    gutRipPose(out, WIND, wWind.f);
    const gWind = wWind.toWorld(out.guard);
    expect(gWind.z - gShow.z).toBeGreaterThan(0.15); // pulled back toward player
    expect(tip(out).distanceTo(wWind.f.B)).toBeCloseTo(WIND_GAP, 4);
    expect(out.edge.x).toBeGreaterThan(0.92); // edge facing right
    expect(clipAt(out, wWind.f)).toBeNull();

    // Entry (IN = 0.42): tip lands directly on his belly button skin.
    const wIn = worldAt(IN, aim);
    gutRipPose(out, IN, wIn.f);
    expect(tip(out).distanceTo(wIn.f.B)).toBeLessThan(0.002);

    // Beat in him (0.46..0.56): clipped inside him, zero roll, guard stays ahead of belly.
    for (let t = THRUST_END; t <= TWIST_START + 1e-9; t += 0.02) {
      const w = worldAt(t, aim);
      gutRipPose(out, t, w.f);
      const s = clipAt(out, w.f);
      expect(s, `clip missing at ${t.toFixed(2)}`).not.toBeNull();
      expect(s!).toBeLessThan(TIP_ALONG);
      expect(out.edge.x).toBeGreaterThan(0.90);
    }

    // Twist & saw (0.56..0.72): rolls CCW through edge-up (+Y) to edge-up-left (-X, +Y).
    const wTwist0 = worldAt(TWIST_START, aim);
    gutRipPose(out, TWIST_START, wTwist0.f);
    const edgeStart = wTwist0.dirToWorld(out.edge);
    let maxUp = 0;
    for (let t = TWIST_START; t <= TWIST_END; t += 0.01) {
      const w = worldAt(t, aim);
      gutRipPose(out, t, w.f);
      maxUp = Math.max(maxUp, w.dirToWorld(out.edge).y);
    }
    const wTwist1 = worldAt(TWIST_END, aim);
    gutRipPose(out, TWIST_END, wTwist1.f);
    const edgeEnd = wTwist1.dirToWorld(out.edge);
    const twistDeg = deg(edgeStart.angleTo(edgeEnd));
    expect(maxUp).toBeGreaterThan(0.85); // rotates CCW up and over, never down
    expect(twistDeg).toBeGreaterThan(105);
    expect(twistDeg).toBeLessThan(150);
    expect(edgeEnd.x).toBeLessThan(-0.35); // edge facing up-left
    expect(edgeEnd.y).toBeGreaterThan(0.75);

    // Rip out (0.80..0.90): moves diagonally up (+Y) and screen-left (-X), cutting part passes mid-chest and right trap, edge leads <= 15 deg.
    const wRip0 = worldAt(RIP_START, aim);
    gutRipPose(out, RIP_START, wRip0.f);
    const gStart = wRip0.toWorld(out.guard);
    let prevMono = wRip0.toWorld(mono(out));
    let worstLead = 0;
    const dt = 1 / 240;
    for (let t = RIP_START + dt; t <= RIP_END + 1e-9; t += dt) {
      const w = worldAt(t, aim);
      gutRipPose(out, t, w.f);
      const curMono = w.toWorld(mono(out));
      const v = curMono.clone().sub(prevMono);
      if (v.length() / dt > 0.5) {
        worstLead = Math.max(worstLead, deg(v.normalize().angleTo(w.dirToWorld(out.edge))));
      }
      prevMono = curMono;
    }
    const wChest = worldAt(CHEST, aim);
    gutRipPose(out, CHEST, wChest.f);
    expect(mono(out).distanceTo(wChest.f.P)).toBeLessThan(0.025);

    const wEnd = worldAt(RIP_END, aim);
    gutRipPose(out, RIP_END, wEnd.f);
    const gEnd = wEnd.toWorld(out.guard);
    const delta = gEnd.clone().sub(gStart);
    expect(delta.y).toBeGreaterThan(0.35); // big rising slash
    expect(delta.x).toBeLessThan(-0.15); // sweeps up-left toward his right shoulder
    expect(worstLead).toBeLessThanOrEqual(15);
    expect(clipAt(out, wEnd.f)).toBeNull();
  });

  it('elliptical-cylinder skin clip covers the entire impaled span and unclips once past his right shoulder', () => {
    const out = bladePose();
    const aim = { yaw: 0, pitch: 0 };
    for (const t of [0.44, 0.50, 0.60, 0.70, 0.78, 0.83]) {
      const w = worldAt(t, aim);
      gutRipPose(out, t, w.f);
      const s = clipAt(out, w.f);
      expect(s, `at ${t}`).not.toBeNull();
      expect(s!).toBeGreaterThan(0.10);
      expect(s!).toBeLessThan(TIP_ALONG);
    }
    const wEnd = worldAt(RIP_END, aim);
    gutRipPose(out, RIP_END, wEnd.f);
    expect(clipAt(out, wEnd.f)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Real arms & katana: armCheck across Trooper, Warden, Sniper
// ---------------------------------------------------------------------------------------------

describe('gut and rip on the real arms (K8, K9)', () => {
  let hands: ExecHands;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    const material = new THREE.MeshStandardMaterial();
    const kit = new Kit({
      hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);
    hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, V(0.75, -0.7, 0.1), V(-0.55, -0.85, 0.1));
  });
  afterAll(() => vi.unstubAllGlobals());

  it('passes armCheck with zero items over limits on Trooper, Warden, and Sniper', () => {
    for (const id of ['trooper', 'warden', 'sniper'] as const) {
      const report = armCheck(gutRip, 'stand', { type: id });
      expect(report.over, `${id}: ${report.over.join('; ')}`).toEqual([]);
      expect(report.roll, `${id} roll`).toBeLessThanOrEqual(5);
      expect(report.cuts).toHaveLength(2);
      expect(report.cuts[0]!.lead, `${id} thrust lead`).toBeLessThanOrEqual(15);
      expect(report.cuts[1]!.lead, `${id} rip lead`).toBeLessThanOrEqual(15);
    }
  });

  it('keeps both palms on the hilt sockets within 1 mm and within reach for both stab and rip grips', () => {
    const out = bladePose();
    for (const [t, turn, rSock] of [[THRUST_END, TURN_STAB, 'gripRturn'], [KILL, TURN_RIP, 'gripR'], [RIP_END, TURN_RIP, 'gripR']] as const) {
      const w = worldAt(t, { yaw: 0, pitch: 0 });
      gutRipPose(out, t, w.f);
      hands.own(true);
      hands.setProp('katana', 'R', true);
      poseKatana(hands, out.guard, out.dir, out.edge, 'two', turn);
      hands.solve(0);
      expect(hands.propSocket('katana')).toBe(rSock);
      const s = hands.prop('katana').sockets.gripLturn!;
      s.updateWorldMatrix(true, false);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      s.matrixWorld.decompose(p, q, sc);
      const palmL = palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3());
      expect(palmL.distanceTo(palmOf(p, q, new THREE.Vector3()))).toBeLessThan(0.001);
      const palmR = palmOf(hands.R.position, hands.R.quaternion, new THREE.Vector3());
      expect(palmL.distanceTo(palmR)).toBeGreaterThan(0.13);
      expect(palmL.distanceTo(palmR)).toBeLessThan(0.17);
      if (t !== THRUST_END) expect(out.guard.length()).toBeLessThan(REACH + 0.06);
      expect(inView(hands.endR.clone(), Math.tan(rad(38)), 1.6)).toBe(false);
      expect(inView(hands.endL.clone(), Math.tan(rad(38)), 1.6)).toBe(false);
    }
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    wristFrame(V(-0.24, -0.5, -0.3), V(0.3, 0.2, -0.9), V(0.2, 0.9, -0.3), wp, wq);
    expect(wp.y).toBeLessThan(-0.4);
  });
});

// ---------------------------------------------------------------------------------------------
// The hooks (steel vs energy blade)
// ---------------------------------------------------------------------------------------------

function fakeApi(energy = false) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -STAND_DIST);
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(76, 1.6);
  const look = (pitch: number, yaw: number, y: number): void => {
    camera.position.set(0, y, 0);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  };
  look(-0.18, 0, 1.62);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const L = { position: new THREE.Vector3(-0.24, -0.5, -0.3), quaternion: new THREE.Quaternion() };
  const calls: string[] = [];
  const poses: { t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; grip: string; turn?: { R?: boolean; L?: boolean } }[] = [];
  const grip = (z: number): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.position.set(0, 0, z);
    return o;
  };
  const sockets = { gripR: grip(0), gripRturn: grip(0), gripLturn: grip(0.15) };
  let now = 0;
  const enemy = { alive: true, yaw: 0 };
  const api = {
    energy, body: 'stand', enemy,
    char: { rig, root, bones } as unknown as CharacterInstance,
    ctx: {
      audio: { play: (id: string) => calls.push(`sound:${id}`) },
      gore: {
        wound: (_c: unknown, d?: DamageInfo) => calls.push(`gore:wound:${Boolean(d?.vaporize)}`),
        tearOpen: (_c: unknown, a: THREE.Vector3, b: THREE.Vector3, d: DamageInfo) => calls.push(`tearOpen:${a.distanceTo(b).toFixed(2)}:${!!d.vaporize}`),
      },
      fx: {
        sparks: (_p: unknown, _d: unknown, n: number) => calls.push(`sparks:${n}`),
        bloodHit: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodHit:${n}`),
        bloodSpray: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodSpray:${n}`),
        bloodDrip: () => calls.push('bloodDrip'),
        bloodJet: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodJet:${n}`),
      },
    },
    point: (_p: string, out: THREE.Vector3) => out.set(0, 1.07, -STAND_DIST + 0.13),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(enemy.yaw, d, out),
    hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
    prop: () => ({ sockets }),
    tear: (a: string, b: string) => calls.push(`tear:${a}:${b}`),
    precut: (planes: readonly unknown[], peel?: { hinge?: unknown; reveal?: boolean }) => {
      calls.push(`precut:${planes.length}:${peel?.reveal === true}:${Boolean(peel?.hinge)}`);
    },
    crescent: (_s: unknown, _d: unknown, _r: number, _w: number, style: string) => calls.push(`crescent:${style}`),
    flick: (m: number) => calls.push(`flick:${m}`),
    katana: {
      pose: (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: string, turn?: { R?: boolean; L?: boolean }) => {
        poses.push({ t: now, guard: guard.clone(), dir: dir.clone(), edge: edge.clone(), grip, turn });
        R.position.copy(guard);
      },
      clip: (m: number | null) => calls.push(`clip:${m === null ? 'null' : 'cut'}`),
      trail: (on: boolean) => calls.push(`trail:${on}`),
      blood: (a: number) => calls.push(`blood:${a}`),
      beam: (a: number) => calls.push(`beam:${a}`),
      tip: (out: THREE.Vector3) => out.set(0, 1, -1),
    },
  } as unknown as SceneApi;
  const frame = (t: number): void => {
    now = t;
    gutRip.hooks!.frame!(api, t, 1 / 60);
  };
  return { api, enemy, calls, poses, frame, look };
}

describe('gut and rip: the hooks', () => {
  it('clips the blade at his skin while inside (IN..UNCLIP) and clears clip on exit and end', () => {
    const f = fakeApi(false);
    gutRip.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (let t = SHOW; t < IN - 0.005; t += 1 / 120) f.frame(t);
    expect(f.calls.every(c => c === 'clip:null')).toBe(true);
    f.calls.length = 0;
    for (let t = IN + 0.01; t <= RIP_START; t += 1 / 60) f.frame(t);
    expect(f.calls.every(c => c === 'clip:cut')).toBe(true);
    f.calls.length = 0;
    f.frame(RIP_END);
    expect(f.calls).toEqual(['clip:null']);
    f.calls.length = 0;
    gutRip.hooks!.end!(f.api, false);
    expect(f.calls).toEqual(['clip:null', 'trail:false']);
  });

  it('steel hooks emit blood, wound, tearOpen (vaporize=false), staged precut, heavy crescent, wet sounds, and bloody blade', () => {
    const f = fakeApi(false);
    gutRip.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['gutrip:impale', 'gutrip:drip', 'gutrip:twist', 'gutrip:tear', 'gutrip:precut', 'gutrip:trailOn', 'gutrip:crescent', 'gutrip:rip', 'gutrip:trailOff', 'gutrip:land']) {
      gutRip.hooks!.cue!(f.api, name);
    }
    gutRip.hooks!.killed!(f.api);
    expect(f.calls).toContain('gore:wound:false');
    expect(f.calls).toContain('bloodHit:1.3');
    expect(f.calls).toContain('bloodDrip');
    expect(f.calls).toContain('bloodJet:1.4');
    expect(f.calls).toContain('bloodJet:2.2');
    expect(f.calls).toContain('precut:1:true:true');
    expect(f.calls).toContain('crescent:heavy');
    expect(f.calls.some(c => c.startsWith('tearOpen:') && c.endsWith(':false'))).toBe(true);
    expect(f.calls).toContain('sound:katana_flesh_hit');
    expect(f.calls).toContain('sound:katana_exec_stab_twist');
    expect(f.calls).toContain('sound:katana_slice_half');
    expect(f.calls).toContain('sound:flesh_tear');
    expect(f.calls).toContain('sound:exec_bleed_gush');
    expect(f.calls).toContain('sound:bone_snap');
    expect(f.calls).toContain('sound:organ_splat');
    expect(f.calls).toContain('blood:1');
  });

  it('energy blade hooks emit sparks, staged precut, wave crescent, plasma, and cauterized tearOpen with zero blood or wet audio (K20)', () => {
    const f = fakeApi(true);
    gutRip.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['gutrip:impale', 'gutrip:drip', 'gutrip:twist', 'gutrip:tear', 'gutrip:precut', 'gutrip:trailOn', 'gutrip:crescent', 'gutrip:rip', 'gutrip:trailOff', 'gutrip:land']) {
      gutRip.hooks!.cue!(f.api, name);
    }
    gutRip.hooks!.killed!(f.api);
    for (const name of [SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) {
      gutRip.hooks!.cue!(f.api, name);
    }
    expect(f.calls).toContain('gore:wound:true');
    expect(f.calls).toContain('precut:1:true:true');
    expect(f.calls).toContain('sparks:16');
    expect(f.calls).toContain('sparks:18');
    expect(f.calls).toContain('sparks:26');
    expect(f.calls).toContain('crescent:wave');
    expect(f.calls).toContain('sound:katana_energy_sear');
    expect(f.calls).toContain('sound:katana_energy_swing');
    expect(f.calls).toContain('beam:0');
    expect(f.calls.some(c => c.startsWith('tearOpen:') && c.endsWith(':true'))).toBe(true);
    const forbidden = new Set([
      'gore:wound:false', 'blood:1', 'blood:0.6', 'blood:0.9',
      'sound:katana_flesh_hit', 'sound:flesh_slosh', 'sound:katana_exec_stab_twist', 'sound:katana_exec_blood_shake',
      'sound:flesh_tear', 'sound:exec_bleed_gush', 'sound:gib_squelch', 'sound:katana_slice_half',
      'sound:bone_snap', 'sound:blood_spray_jet', 'sound:organ_splat', 'sound:limb_thud',
    ]);
    expect(f.calls.some(c => forbidden.has(c) || c.startsWith('bloodHit') || c.startsWith('bloodSpray') || c.startsWith('bloodDrip') || c.startsWith('bloodJet'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Whole scene on the real EnemyManager, Outpost and damage model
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
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(),
    update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn() } as unknown as CharacterInstance;
}

function game(energy: boolean) {
  const tears: { t: number; a: THREE.Vector3; b: THREE.Vector3; d: DamageInfo }[] = [];
  const slices: { t: number }[] = [];
  let started = -1;
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(),
    slice: vi.fn(() => { slices.push({ t: ctx.time.playerElapsed - started }); }),
    tearOpen: vi.fn((_c: unknown, a: THREE.Vector3, b: THREE.Vector3, d: DamageInfo) => {
      tears.push({ t: ctx.time.playerElapsed - started, a: a.clone(), b: b.clone(), d });
    }),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true), flickLine: vi.fn(),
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
  const log: { what: string; t: number }[] = [];
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const record = (name: string) => new Proxy({}, { get: (_t, call) => (...a: unknown[]) => { log.push({ what: `${name}.${String(call)}(${a.filter(x => typeof x !== 'object').join(',')})`, t: ctx.time.playerElapsed - started }); } });
  (ctx as { fx: unknown }).fx = record('fx');
  (ctx as { camera: unknown }).camera = record('camera');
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
  const katana: string[] = [];
  let shown = false;
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripR: socketStub, gripRturn: socketStub, gripLturn: socketStub }, parts: {} };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean, socket?: string) => {
      if (id === 'katana' && show !== shown) props.push(`${id}:${hand}:${show}:${socket ?? ''}`);
      if (id === 'katana') shown = show;
    },
    placeProp: vi.fn(), gripTarget: vi.fn(), setHand: vi.fn(), solve: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : undefined),
    setKatana: (o: { energy: boolean }) => katana.push(`energy:${o.energy}`),
    clipBlade: (m: number | null) => { if (m !== null) katana.push('clip'); },
    trail: (on: boolean) => katana.push(`trail:${on}`),
    bladeBlood: (a: number) => katana.push(`blood:${a}`),
    beam: (a: number) => katana.push(`beam:${a}`),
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
  const man = () => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.injuries.condition = 'mortal';
    s.injuries.mortalUntil = Infinity;
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaSkewer');
  };
  return { ctx, o, x, player, hands, props, katana, log, tears, slices, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('gut and rip on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const energy of [false, true]) {
    it(`${energy ? 'energy blade' : 'steel'}: tearOpen at 0.66 before diagonal slice kill at 0.86, no slow motion, untouchable, free at 1.75`, () => {
      const g = game(energy);
      const s = g.man();
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaSkewer');
      for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);
      expect(kills).toHaveLength(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaSkewer');
      // First gore: tearOpen (~25 cm) happens before the diagonal rip slice kill.
      expect(g.tears).toHaveLength(1);
      expect(g.tears[0]!.a.distanceTo(g.tears[0]!.b)).toBeCloseTo(0.26, 2);
      expect(g.tears[0]!.d.vaporize === true).toBe(energy);
      expect(g.slices).toHaveLength(1);
      expect(g.tears[0]!.t).toBeLessThan(g.slices[0]!.t);
      expect(g.gore.slice).toHaveBeenCalledTimes(1);
      const sliceDamage = (g.gore.slice.mock.calls[0] as unknown[])[3] as DamageInfo;
      expect(sliceDamage.sliceOpts?.hinge).toBeDefined();
      expect(sliceDamage.sliceOpts?.reveal).toBe(true);
      // Katana shown at 0.18 with gripRturn, hidden during shake.
      expect(g.props).toEqual(['katana:R:true:gripRturn', 'katana:R:false:']);
      expect(g.katana).toContain(`energy:${energy}`);
      expect(g.katana).toContain('trail:true');
      expect(g.katana[g.katana.length - 1]).toBe('trail:false');
      if (energy) {
        expect(g.katana).not.toContain('blood:1');
        expect(g.katana).toContain('beam:0');
        expect(g.log.some(l => [
          'katana_flesh_hit', 'flesh_slosh', 'katana_exec_stab_twist', 'flesh_tear',
          'exec_bleed_gush', 'gib_squelch', 'katana_slice_half', 'bone_snap', 'blood_spray_jet',
          'organ_splat', 'limb_thud', 'katana_exec_blood_shake',
        ].includes(l.what) || l.what.startsWith('fx.blood'))).toBe(false);
      } else {
        expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
        expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
        // Steel sparks only at the crossed plate, with no energy trail or sear.
        const sparks = g.log.filter(l => l.what.startsWith('fx.sparks'));
        expect(sparks).toHaveLength(1);
        expect(sparks[0]!.what).toBe(`fx.sparks(18,${0xffe0a0})`);
        expect(Math.abs(sparks[0]!.t - IN)).toBeLessThanOrEqual(1 / 60 + 1e-6);
        expect(g.log.some(l => l.what === 'armor_plate_off' && l.t === sparks[0]!.t)).toBe(true);
      }
      expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
      expect(ends).toHaveLength(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }
});

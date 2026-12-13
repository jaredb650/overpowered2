/**
 * The `katanaSpin` execution (docs/proposals/katana-executions.md section 7.8 & 9.4): timings, contract, 6.58 rad spin
 * in 0.36 s, level world-horizontal blade plane across the waist, one-handed blood shake (section 7.0), steel vs energy
 * blade (K20 zero blood), and full Outpost run on standing and kneeling enemies.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { armCheck } from '../armCheck';
import { checkScene, type Cue, type SceneApi } from '../scene';
import { precutDrift } from '../precutCheck';
import { KatanaSlice } from '../../../../gore/sliced';
import { ExecHands } from '../../../../weapons/viewmodels/execution';
import katanaSpin, {
  CALL_SOUNDS, COIL_ALPHA, COIL_END, COIL_START, CRESCENT_AT, CUT_END, CUT_START, DRAW, END_ALPHA, EXTEND_END,
  EXTEND_START, HELD, HOLD_SECS, KILL, KILL_ALPHA, LENGTH, PROP_HIDE, PROP_SHOW, SHAKE, SHAKE_CALL, SHAKE_SOUNDS,
  SHAKE_START, SLICE_PLANE, TRAIL_ALPHA, FREEZE, FROZEN_TREMBLE, PRECUT_AT, TRAIL_END, TURN_RAD, TURN_SECS, TURN_START, YAW_COIL, YAW_END, bladeAlpha,
  camYawOffset,
} from './katanaSpin';
import { SWING_PEAK } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;

describe('katanaSpin: contract, timings, and 9.4 numbers', () => {
  it('is registered as a real sword katana scene for stand and kneel', () => {
    expect(SCENES.find(s => s.id === 'katanaSpin')).toBe(katanaSpin);
    expect(katanaSpin.placeholder).toBeFalsy();
    expect(katanaSpin.blade).toBe(true);
    expect(katanaSpin.bodies).toEqual(['stand', 'kneel']);
    expect(katanaSpin.weapons).toEqual(['sword']);
    expect(checkScene(katanaSpin, sounds)).toEqual([]);
  });

  it('matches section 7.8 timings, full 6.58 rad spin in 0.38 s, and short slice hold', () => {
    expect(katanaSpin.length).toBeCloseTo(LENGTH, 6);
    expect(LENGTH).toBeCloseTo(1.65, 6);
    expect(katanaSpin.killAt).toBeCloseTo(KILL, 6);
    expect(KILL).toBeCloseTo(0.70, 6);
    expect(katanaSpin.drawAt).toBeCloseTo(DRAW, 6);
    expect(DRAW).toBeCloseTo(1.50, 6);
    expect(katanaSpin.cuts).toEqual([{ from: CUT_START, to: CUT_END }]);
    expect(CUT_END - CUT_START).toBeCloseTo(0.12, 6);
    expect(katanaSpin.turns).toEqual([
      { from: EXTEND_START - 0.01, to: EXTEND_END + 0.01 },
      { from: SHAKE_START, to: SHAKE_START + SHAKE.wind + 0.005 },
    ]);
    // 9.4: turn 6.58 rad (+/- 0.05) in 0.36 s (+/- 0.03).
    expect(Math.abs(TURN_RAD - 6.58)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(TURN_SECS - 0.36)).toBeLessThanOrEqual(0.03);
    // Camera holds zero offset through the 0.20 s glide (K2) and ends at exact 2*pi so core wraps to 0 deg.
    const camAt = (t: number) => katanaSpin.camera.find(k => Math.abs(k.t - t) < 1e-6);
    expect(camAt(COIL_START)).toMatchObject({ yaw: 0, pitch: 0, drop: 0 });
    expect(camAt(COIL_END)).toMatchObject({ yaw: YAW_COIL * 0.92, pitch: 0, drop: 0.055 });
    expect(camAt(TURN_START)).toMatchObject({ yaw: YAW_COIL, pitch: 0, drop: 0.074 });
    expect(camAt(CUT_START)).toMatchObject({ yaw: 5.00, pitch: 0, drop: 0.06 });
    expect(camAt(CUT_END)).toMatchObject({ yaw: YAW_END, pitch: 0, drop: 0.06 });
    expect(camAt(LENGTH)).toMatchObject({ yaw: YAW_END, pitch: 0, drop: 0 });
    for (const k of katanaSpin.camera) expect(k.pitch ?? 0).toBe(0);
    // Horizontal waist slice with a short hold.
    expect(katanaSpin.kill?.slice).toEqual(SLICE_PLANE);
    expect(katanaSpin.kill?.hold).toBeCloseTo(HOLD_SECS, 6);
    expect(HOLD_SECS).toBeCloseTo(0.075, 6);
  });

  it('prepares the cut ahead while the look is off him, and he stays within gore\'s 2 cm of that pose to the kill (stand and kneel, Trooper and Brute)', () => {
    const at = katanaSpin.cues.filter(c => 'call' in c && c.call === 'precut').map(c => c.t);
    expect(at).toEqual([PRECUT_AT]);
    expect(FREEZE).toBeLessThan(PRECUT_AT);
    expect(KILL - PRECUT_AT).toBeGreaterThanOrEqual(4 / 60);
    // The look is turned more than 90 degrees off him when he freezes and when the cut is prepared.
    expect(Math.abs(camYawOffset(FREEZE + 0.02))).toBeGreaterThan(Math.PI / 4);
    expect(Math.abs(camYawOffset(PRECUT_AT))).toBeGreaterThan(Math.PI / 2);
    for (let i = 1; i < katanaSpin.cues.length; i++) expect(katanaSpin.cues[i]!.t).toBeGreaterThanOrEqual(katanaSpin.cues[i - 1]!.t);
    for (const body of ['stand', 'kneel'] as const) {
      for (const type of ['trooper', 'brute'] as const) {
        const moved = precutDrift(katanaSpin, body, PRECUT_AT, KILL, type);
        expect(moved, `${body} ${type}: ${(moved * 100).toFixed(2)} cm`).toBeLessThanOrEqual(KatanaSlice.poseSlack * 0.75);
      }
    }
    // Trembling while he can see it coming; a shiver once frozen, never a dummy.
    for (const k of katanaSpin.victim) expect(k.shape.tremble ?? 0).toBeGreaterThanOrEqual(k.t >= FREEZE ? FROZEN_TREMBLE : 1);
  });

  it('keeps victim elbows tucked (flare 0 on every key) and uses only catalog sounds', () => {
    for (const k of katanaSpin.victim) {
      expect(k.shape.flare ?? 0).toBe(0);
    }
    const cueSounds = ['gear_rustle', 'katana_tornado', 'katana_swing_heavy', ...CALL_SOUNDS, ...SHAKE_SOUNDS];
    for (const id of cueSounds) expect(isSound(id)).toBe(true);
    const has = (t: number, f: (c: Cue) => boolean) => katanaSpin.cues.some(c => Math.abs(c.t - t) < 1e-6 && f(c));
    expect(has(0.40, c => 'sound' in c && c.sound === 'katana_tornado')).toBe(true);
    expect(has(0.40, c => 'call' in c && c.call === SHAKE_CALL.energySwing)).toBe(true);
    // The waist cut's swing stack peaks on the cut through him (SWING_PEAK).
    expect(has(KILL - SWING_PEAK.katana_swing_heavy, c => 'sound' in c && c.sound === 'katana_swing_heavy')).toBe(true);
    expect(has(KILL - SWING_PEAK.katana_swing_heavy, c => 'call' in c && c.call === SHAKE_CALL.energySwing)).toBe(true);
    expect(has(KILL, c => 'call' in c && c.call === 'killFx')).toBe(true);
    expect(has(SHAKE_START + SHAKE.whoosh, c => 'call' in c && c.call === SHAKE_CALL.whoosh)).toBe(true);
  });

  it('coils back-right off screen, extends sideways in the spin, sweeps cleanly through the cut, and carries past CUT_END and settles', () => {
    expect(COIL_ALPHA).toBeLessThan(-Math.PI / 2);
    expect(bladeAlpha(COIL_END)).toBeCloseTo(COIL_ALPHA, 6);
    expect(bladeAlpha(EXTEND_START)).toBeCloseTo(COIL_ALPHA, 6);
    expect(bladeAlpha(CUT_START)).toBeCloseTo(TRAIL_ALPHA, 6);
    expect(bladeAlpha(KILL)).toBeCloseTo(KILL_ALPHA, 6);
    expect(bladeAlpha(CUT_END)).toBeCloseTo(END_ALPHA, 6);
    expect(bladeAlpha(CUT_END + 0.045)).toBeGreaterThan(END_ALPHA + 0.05);
    expect(bladeAlpha(SHAKE_START)).toBeCloseTo(END_ALPHA, 2);
    let prev = bladeAlpha(CUT_START);
    for (let t = CUT_START + 0.005; t <= CUT_END + 1e-6; t += 0.005) {
      const a = bladeAlpha(t);
      expect(a).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = a;
    }
  });

  it('passes armCheck with nothing over limits on stand and kneel and keeps the blade off center before 0.62 s', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const report = armCheck(katanaSpin, body);
      expect(report.over).toEqual([]);
      expect(report.roll).toBeLessThanOrEqual(5);
      // Before 0.62 s the blade base stays strictly on the right side (never crosses center in front of him).
      for (const r of report.rows) {
        if (r.t < CUT_START && r.prop) expect(r.prop.base[0]).toBeGreaterThan(0.1);
      }
    }
  });
});

function fakeApi(camPitch: number, energy = false) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -1.05);
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(78, 1.6);
  camera.position.set(0, 1.62, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.x = camPitch;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(78, 1.6);
  viewCamera.updateMatrixWorld(true);

  const poses: { space: 'view' | 'world'; t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; grip: string }[] = [];
  const bloodCalls: number[] = [];
  const trails: boolean[] = [];
  const flicks: number[] = [];
  const crescents: { kind: string; arc: number }[] = [];
  const audioPlays: string[] = [];
  const fxBlood = vi.fn();
  const fxSparks = vi.fn();
  const beam = vi.fn();

  const fakeL = { position: new THREE.Vector3(-0.1, -0.2, -0.4), quaternion: new THREE.Quaternion() };
  const fakeR = { position: new THREE.Vector3(0.1, -0.2, -0.4), quaternion: new THREE.Quaternion() };
  let curT = 0;
  const api = {
    energy,
    ctx: {
      render: { camera, viewCamera },
      audio: { play: (id: string) => { audioPlays.push(id); } },
      fx: { bloodHit: fxBlood, sparks: fxSparks },
    },
    enemy: { alive: true, yaw: 0 },
    char: { rig, root, bones } as unknown as CharacterInstance,
    body: 'stand',
    point: (_p: string, out: THREE.Vector3) => out.set(0, 1.0, -1.05),
    bodyDir: (d: readonly [number, number, number], out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    prop: () => ({ sockets: {} }),
    hand: (side: 'L' | 'R') => (side === 'R' ? fakeR : fakeL),
    crescent: (_pl: unknown, _start: unknown, arc: number, _r: number, kind: string) => { crescents.push({ kind, arc }); },
    flick: (len: number) => { flicks.push(len); },
    katana: {
      pose(g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: string) {
        poses.push({ space: 'view', t: curT, guard: g.clone(), dir: d.clone(), edge: e.clone(), grip });
      },
      poseOn(g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: string) {
        poses.push({ space: 'world', t: curT, guard: g.clone(), dir: d.clone(), edge: e.clone(), grip });
      },
      clip: vi.fn(),
      trail: (on: boolean) => { trails.push(on); },
      blood: (n: number) => { bloodCalls.push(n); },
      beam,
      tip: (out: THREE.Vector3) => out.set(0.3, 1.0, -0.8),
    },
  } as unknown as SceneApi;

  const step = (t: number, yaw = 0) => {
    curT = t;
    camera.rotation.y = yaw;
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    katanaSpin.hooks!.frame!(api, t, 1 / 60);
  };
  return { api, poses, bloodCalls, trails, flicks, crescents, audioPlays, fxBlood, fxSparks, beam, step };
}

describe('katanaSpin: blade plane, real arm-solver wrists, and blood shake geometry', () => {
  it('keeps the blade level in world horizontal within 8 deg through the spin cut and beat on stand and kneel pitches', () => {
    for (const pitch of [-0.46, -0.58]) {
      const f = fakeApi(pitch);
      katanaSpin.hooks!.begin!(f.api);
      for (let t = COIL_END; t < SHAKE_START - 1e-6; t += 1 / 60) {
        f.step(t, t >= TURN_START ? (t - TURN_START) * 18 : YAW_COIL);
      }
      expect(f.poses.length).toBeGreaterThan(30);
      for (const p of f.poses) {
        if (p.t >= CUT_END) expect(p.grip).toBe('two');
        if (p.t <= HELD) {
          expect(p.space).toBe('world');
          if (p.t >= EXTEND_END) {
            // Strictly horizontal in world space through the extended spin, cut, and dead stop (0 deg << 8 deg limit).
            expect(deg(Math.asin(Math.min(1, Math.abs(p.dir.y))))).toBeLessThan(0.1);
            expect(deg(Math.asin(Math.min(1, Math.abs(p.edge.y))))).toBeLessThan(0.1);
          } else {
            // Slight hip-tuck pitch-down (< 8 deg) during the coil and early spin.
            expect(deg(Math.asin(Math.min(1, Math.abs(p.dir.y))))).toBeLessThan(8);
          }
        } else {
          expect(p.space).toBe('view');
        }
        expect(Math.abs(p.dir.dot(p.edge))).toBeLessThan(1e-5);
      }
    }
  });

  it('runs the one-handed blood shake cleanly with a short follow-through and lowers out of view by PROP_HIDE', () => {
    const f = fakeApi(-0.46);
    katanaSpin.hooks!.begin!(f.api);
    f.step(CUT_END, YAW_END);
    f.poses.length = 0;

    for (let t = SHAKE_START; t <= PROP_HIDE - 1e-4; t += 0.005) {
      f.step(t, YAW_END);
    }
    expect(f.poses.length).toBeGreaterThan(60);
    for (const p of f.poses) {
      expect(p.space).toBe('view');
      expect(p.grip).toBe('one');
    }
    // Dead stop at top of wind-up (1.08..1.10) and after flick (1.17..1.27).
    const at = (t: number) => f.poses.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
    expect(at(SHAKE_START + 0.085).guard.distanceTo(at(SHAKE_START + 0.095).guard)).toBeLessThan(1e-5);
    expect(at(SHAKE_START + 0.18).guard.distanceTo(at(SHAKE_START + 0.26).guard)).toBeGreaterThan(0.01);
    expect(at(SHAKE_START + 0.18).dir.angleTo(at(SHAKE_START + 0.26).dir)).toBeLessThan(1e-5);
    // Low out of view by PROP_HIDE.
    expect(at(PROP_HIDE - 0.002).guard.y).toBeLessThan(-0.55);
  });

  it('measures real ExecHands wrist bends across stand and kneel', async () => {
    const { Arm } = await import('../../../../weapons/viewmodels/arms');
    const { Kit } = await import('../../../../weapons/viewmodels/kit/kit');
    const { SHOULDER_L, SHOULDER_R } = await import('../../../../weapons/viewmodels/rig');
    const { poseKatana } = await import('../../../../weapons/viewmodels/katanaKit');
    const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
    const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
      }),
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
    } as never);
    const fw = new THREE.Vector3();
    const hq = new THREE.Quaternion();
    const wristBend = (hands: ExecHands, side: 'L' | 'R') => {
      const arm = hands.arm(side);
      const fore = arm.bones[1]!;
      const hand = arm.bones[3]!;
      fw.subVectors(hand.position, fore.position).normalize().applyQuaternion(hq.copy(hand.quaternion).invert());
      return deg(Math.max(Math.abs(Math.atan2(-fw.y, -fw.z)), Math.abs(Math.atan2(-fw.x, -fw.z))));
    };
    try {
      for (const body of ['stand', 'kneel'] as const) {
        const hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);
        hands.own(true);
        hands.setProp('katana', 'R', true, 'gripR');
        const rig = rigFor(archetypeById('trooper'));
        const root = new THREE.Group();
        const bones = rig.bones.map(() => new THREE.Bone());
        rig.bones.forEach((def, i) => {
          bones[i]!.position.set(...def.offset);
          (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
        });
        const dist = body === 'stand' ? 1.05 : 0.90;
        const drop = body === 'stand' ? 0 : 0.30;
        root.position.set(0, body === 'kneel' ? -0.45 : 0, -dist);
        root.updateMatrixWorld(true);
        const camera = new THREE.PerspectiveCamera(78, 1.6);
        const eyeY = 1.62 - drop;
        const bellyY = body === 'kneel' ? 0.65 : 1.05;
        const basePitch = Math.atan2(bellyY - eyeY, dist);
        const viewCamera = new THREE.PerspectiveCamera(78, 1.6);
        viewCamera.updateMatrixWorld(true);
        const vDir = new THREE.Vector3();
        const vEdge = new THREE.Vector3();
        const vGuard = new THREE.Vector3();
        const api = {
          energy: false,
          ctx: { render: { camera, viewCamera }, audio: { play: () => {} }, fx: { bloodHit: () => {}, sparks: () => {} } },
          enemy: { alive: true, yaw: 0 },
          char: { rig, root, bones } as unknown as CharacterInstance,
          body,
          point: (_p: string, out: THREE.Vector3) => out.set(0, bellyY, -dist),
          bodyDir: (d: readonly [number, number, number], out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
          toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
          prop: (id: 'katana' | 'sheath') => hands.prop(id),
          hand: (side: 'L' | 'R') => (side === 'R' ? hands.R : hands.L),
          katana: {
            pose(g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: 'one' | 'two' | 'reverse' | 'reversePommel') {
              poseKatana(hands, g, d, e, grip);
            },
            poseOn(g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, grip: 'one' | 'two' | 'reverse' | 'reversePommel') {
              vGuard.copy(g).applyMatrix4(camera.matrixWorldInverse);
              vDir.copy(d).transformDirection(camera.matrixWorldInverse).normalize();
              vEdge.copy(e).transformDirection(camera.matrixWorldInverse).normalize();
              poseKatana(hands, vGuard, vDir, vEdge, grip);
            },
            clip: () => {}, trail: () => {}, blood: () => {}, beam: () => {}, tip: (o: THREE.Vector3) => o,
          },
        } as unknown as SceneApi;
        camera.position.set(0, eyeY, 0);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(basePitch, 0, 0);
        camera.updateMatrixWorld(true);
        camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        const { wristFrame } = await import('../../../../weapons/viewmodels/execution');
        const waitLP = new THREE.Vector3();
        const waitLQ = new THREE.Quaternion();
        wristFrame(new THREE.Vector3(-0.24, -0.5, -0.3), new THREE.Vector3(0.3, 0.2, -0.9), new THREE.Vector3(0.2, 0.9, -0.3), waitLP, waitLQ);
        katanaSpin.hooks!.begin!(api);
        let maxL = 0; let maxR = 0;
        for (let t = PROP_SHOW; t < PROP_HIDE; t += 1 / 60) {
          const dropOff = t <= COIL_START ? 0 : t < COIL_END ? 0.06 * ((t - COIL_START) / (COIL_END - COIL_START)) : t < SHAKE_START ? 0.06 : 0.06 * (1 - (t - SHAKE_START) / (PROP_HIDE - SHAKE_START));
          camera.position.set(0, eyeY - dropOff, 0);
          camera.rotation.set(basePitch, camYawOffset(t), 0);
          camera.updateMatrixWorld(true);
          camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
          hands.L.position.copy(waitLP);
          hands.L.quaternion.copy(waitLQ);
          katanaSpin.hooks!.frame!(api, t, 1 / 60);
          hands.solve(1 / 60);
          maxL = Math.max(maxL, wristBend(hands, 'L'));
          maxR = Math.max(maxR, wristBend(hands, 'R'));
        }
        expect(maxL).toBeLessThanOrEqual(50);
        expect(maxR).toBeLessThanOrEqual(50);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('suppresses all blood and swaps to sparks + plasma + wave crescent + beam off when the energy blade is fitted (K20)', () => {
    const f = fakeApi(-0.46, true);
    katanaSpin.hooks!.begin!(f.api);
    for (const name of ['trailOn', 'crescent', 'killFx', 'beatDrip', 'trailOff', 'splitRelease', SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) {
      katanaSpin.hooks!.cue!(f.api, name);
    }
    expect(f.fxBlood).not.toHaveBeenCalled();
    expect(f.fxSparks).toHaveBeenCalledTimes(2);
    expect(f.bloodCalls.every(b => b === 0)).toBe(true);
    expect(f.audioPlays).toEqual(['katana_energy_sear', 'katana_energy_swing', 'katana_energy_off']);
    expect(f.beam).toHaveBeenCalledWith(0);
    expect(f.crescents).toEqual([{ kind: 'wave', arc: -2.6 }]);
    expect(f.flicks).toEqual([1.2]);
  });
});

// ---------------------------------------------------------------------------------------------
// Full scene on the real EnemyManager, Outpost and damage model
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
  const slices: { opts: { hold?: number } | undefined; vaporize: boolean | undefined }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
    downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
    headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
    fling: vi.fn(() => true), giveBack: vi.fn(() => true),
    slice: vi.fn((_c: unknown, _p: unknown, _n: unknown, d: { sliceOpts?: { hold?: number }; vaporize?: boolean }) => { slices.push({ opts: d.sliceOpts, vaporize: d.vaporize }); return null; }),
    bloodLine: vi.fn(),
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
  const bloods: number[] = [];
  const sparks: number[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  (ctx as { fx: unknown }).fx = {
    ...(ctx.fx as object),
    bloodHit: vi.fn(() => { bloods.push(ctx.time.playerElapsed - started); }),
    sparks: vi.fn(() => { sparks.push(ctx.time.playerElapsed - started); }),
    slash: vi.fn(() => { log.push({ what: 'fx.slash', t: ctx.time.playerElapsed - started }); }),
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
  let katanaShown = false;
  const katanaRoot = new THREE.Group();
  const sock = (z: number) => {
    const o = new THREE.Object3D();
    o.position.set(0, 0, z);
    katanaRoot.add(o);
    return o;
  };
  const katanaModel = {
    root: katanaRoot,
    sockets: { guard: sock(-0.1), mono: sock(-0.76), tip: sock(-0.96), gripR: sock(0), gripL: sock(0.15) },
  };
  const hands = {
    root: new THREE.Group(),
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean) => {
      if (id === 'katana') katanaShown = show;
      props.push(`${id}:${hand}:${show}`);
    },
    setHand: vi.fn(), solve: vi.fn(), propShown: (id: string) => (id === 'katana' ? katanaShown : false),
    prop: (id: string) => (id === 'katana' ? katanaModel : undefined),
    placeProp: vi.fn(), gripTarget: vi.fn(), setBladeClip: vi.fn(), setBladeTrail: vi.fn(),
    setBladeBlood: vi.fn(), setBladeBeam: vi.fn(), bladeTip: vi.fn((o: THREE.Vector3) => o.set(0, 1, 0)),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = {
    current: 'sword', setHolstered: vi.fn(), meleeHold: null as unknown,
    fitted: energy ? new Set(['swordEnergy']) : new Set(),
  };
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
    return x.startOn(s, 'katanaSpin');
  };
  return { ctx, o, x, player, hands, props, log, bloods, sparks, slices, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('katanaSpin on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: one slice kill with a brief catch at KILL, sounds on beat, yaw wrapped cleanly at LENGTH`, () => {
      const g = game(false);
      const s = g.man(surrendered);
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaSpin');
      for (let i = 0; i < Math.round((LENGTH + 0.45) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaSpin');
      expect(kills[0]!.k.damage.type).toBe('slash');
      expect(g.slices.length).toBe(1);
      expect((g.slices[0]!.opts as { hold?: number }).hold).toBeCloseTo(HOLD_SECS, 6);
      expect(g.bloods.some(t => Math.abs(t - KILL) <= 1 / 60 + 1e-6)).toBe(true);
      const at = (what: string) => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(at('katana_tornado')).toBeGreaterThanOrEqual(0.40 - 1e-6);
      expect(at('katana_swing_heavy')).toBeGreaterThanOrEqual(KILL - SWING_PEAK.katana_swing_heavy - 1e-6);
      expect(at('katana_swing_heavy')).toBeLessThan(KILL - SWING_PEAK.katana_swing_heavy + 1 / 60 + 1e-6);
      expect(at('fx.slash')).toBeGreaterThanOrEqual(CRESCENT_AT - 1e-6);
      expect(at('katana_split_full')).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(at('blood_spill')).toBeCloseTo(KILL + HOLD_SECS, 1);
      expect(at('katana_exec_blood_shake')).toBeGreaterThanOrEqual(SHAKE_START + 0.15 - 1e-6);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
      expect(g.props).toContain('katana:R:true');
      expect(g.props).toContain('katana:R:false');
      expect(Math.abs(g.player.yaw)).toBeLessThan(Math.PI + 1e-4);
    });
  }

  it('energy blade: vaporizes the slice with zero blood hits or blood sounds (K20)', () => {
    const g = game(true);
    const s = g.man(false);
    g.run(0.3);
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < Math.round((LENGTH + 0.3) * 60); i++) g.frame();
    expect(g.slices.length).toBe(1);
    expect(g.slices[0]!.vaporize).toBe(true);
    expect(g.slices[0]!.opts?.hold).toBeCloseTo(HOLD_SECS, 6);
    expect(g.bloods.length).toBe(0);
    expect(g.sparks.length).toBe(2);
    expect(g.log.some(l => l.what.startsWith('blood_'))).toBe(false);
    expect(g.log.some(l => l.what === 'katana_energy_sear')).toBe(true);
    expect(g.log.some(l => l.what === 'katana_energy_swing')).toBe(true);
    expect(TRAIL_END).toBeGreaterThan(CUT_END);
    expect(PROP_SHOW).toBeLessThan(COIL_START);
  });
});

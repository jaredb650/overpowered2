/**
 * The rising split (scenes/katanaRise.ts, katana plan section 7.6): its times and tracks against the contract, the blade's
 * pose from the plane on him (one plane, exact contacts, the edge leading, no roll), both hands on the real arms, the
 * hooks with steel and with the energy blade, and the whole scene once on the real Outpost and damage model.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { ExecHands, inView, palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladePose, poseKatana, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { REACH, bodyDir, checkScene, sampleCamera, type Body, type SceneApi, type V3 } from '../scene';
import { precutDrift } from '../precutCheck';
import { KatanaSlice } from '../../../../gore/sliced';
import rise, {
  CALL_SOUNDS, CUT, DRAW, HELD, HIP, HIP_DOWN, HIP_OFF, HOLD, KILL, LEFT_FROM, LEFT_ON, LENGTH, LINE, MONO_ALONG, MONO_EDGE, PART,
  PASS_MAX, PASS_MIN, READY, SHAKE_AT, SHOW, SKIN, SLICE, STOP, SWING_NORMAL, SWING_TILT, TIP_ALONG, TRAIL_OFF, TUNE, TURN, WIND, FREEZE, FROZEN_TREMBLE, PRECUT_AT,
  clipAt, riseFrame, risePose, through, type PlaneKey,
} from './katanaRise';
import { SHAKE, SHAKE_CALL, SWING_PEAK, shakeDrawAt, shakeLength } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const rad = THREE.MathUtils.degToRad;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const v3 = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

// ---------------------------------------------------------------------------------------------
// The numbers
// ---------------------------------------------------------------------------------------------

describe('the rising split: its numbers', () => {
  it('is the registry\'s katanaRise, real, for stand and kneel, with the katana only', () => {
    expect(SCENES.find(s => s.id === 'katanaRise')).toBe(rise);
    expect(rise.placeholder).toBeFalsy();
    expect(rise.bodies).toEqual(['stand', 'kneel']);
    expect(rise.weapons).toEqual(['sword']);
    expect(rise.blade).toBe(true);
    expect(rise.fov).toBe(76);
    expect(rise.framing.stand).toEqual({ dist: 1.1, aim: 'sternum', drop: 0 });
    expect(rise.framing.kneel).toEqual({ dist: 0.9, aim: 'sternum', drop: 0.25 });
  });

  it('keeps the scene contract (K22)', () => {
    expect(checkScene(rise, sounds)).toEqual([]);
  });

  it('times: shown 0.18, wind-up 0.40, still to 0.46, the cut 0.46 to 0.55, hip 0.50, kill 0.52, shake 0.85, draw 1.35, free 1.50 (K1)', () => {
    expect(SHOW).toBe(0.18);
    expect(READY).toBeGreaterThan(SHOW);
    expect(READY).toBeLessThan(WIND);
    expect(WIND).toBe(0.4);
    expect(CUT).toBe(0.46);
    // Law 2: still 0.03 to 0.08 s at the top of the wind-up.
    expect(CUT - WIND).toBeGreaterThanOrEqual(0.03);
    expect(CUT - WIND).toBeLessThanOrEqual(0.08);
    expect(HIP).toBe(0.5);
    expect(KILL).toBe(0.52);
    expect(STOP).toBe(0.55);
    // Law 3: the whole arc in 0.05 to 0.10 s.
    expect(STOP - CUT).toBeGreaterThanOrEqual(0.05);
    expect(STOP - CUT).toBeLessThanOrEqual(0.1 + 1e-9);
    // Gore's own hold is 0.14 s: the halves let go at 0.66.
    expect(PART).toBeCloseTo(KILL + 0.14, 9);
    // Law 7: stopped for 0.08 s and more, in fact 0.30 s.
    expect(HELD - STOP).toBeGreaterThanOrEqual(0.08);
    expect(SHAKE_AT - STOP).toBeCloseTo(0.3, 9);
    expect(SHAKE_AT).toBe(0.85);
    expect(DRAW).toBeCloseTo(1.35, 9);
    expect(LENGTH).toBeCloseTo(1.5, 9);
    expect(rise.killAt).toBe(KILL);
    expect(rise.drawAt).toBe(shakeDrawAt(SHAKE_AT));
    expect(rise.length).toBe(shakeLength(SHAKE_AT));
    expect(rise.length).toBeLessThanOrEqual(2.1);
    expect(rise.cuts).toEqual([{ from: CUT, to: STOP }]);
    // The one turn of the blade about its length: the shake's, inside the shake's carry.
    expect(rise.turns).toHaveLength(1);
    expect(rise.turns![0]!.from).toBe(SHAKE_AT);
    expect(rise.turns![0]!.to).toBeLessThan(SHAKE_AT + SHAKE.snap);
  });

  it('one kill: a slash that cuts him in two on the slice plane, the halves parting at 1.2 m/s and sliding at 0.8', () => {
    const k = rise.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.at).toBe('sternum');
    expect(k.dir).toEqual([-0.5, 0.8, -0.3]);
    expect(k.force).toBe(40);
    expect(k.over).toBe(100);
    expect(k.slice).toBe(SLICE);
    expect(k.part).toBe(1.2);
    expect(k.slide).toBe(0.8);
    // The 0.14 s hold the scene is timed on (`PART`), asked for since gore's own went to 0.22; no more planes.
    expect(k.hold).toBe(0.14);
    expect(PART - KILL).toBeCloseTo(k.hold!, 6);
    expect(k.more).toBeUndefined();
    expect(k.fling).toBeUndefined();
    expect(k.gib).toBeUndefined();
    // No slow motion, no hit-stop: nothing in the scene can ask for either (no `fov` punch stands in for one).
    expect(rise.cues.some(c => 'fov' in c)).toBe(false);
  });

  it('the slice plane is the table\'s, and the swing plane is it turned 6 degrees about his own cut line (K13 allows 8)', () => {
    expect(SLICE.at).toBe('sternum');
    expect(SLICE.off).toEqual([0, -0.15, -0.14]);
    const n = v3(SLICE.normal);
    expect(n.length()).toBeCloseTo(1, 3);
    // The table's [0.81, 0.58, 0], made of length 1.
    expect(deg(n.angleTo(V(0.81, 0.58, 0)))).toBeLessThan(0.05);
    const line = v3(LINE);
    expect(line.length()).toBeCloseTo(1, 3);
    // The line runs up and to his right (the screen's left): from his left hip to his right shoulder.
    expect(line.x).toBeLessThan(0);
    expect(line.y).toBeGreaterThan(0);
    expect(Math.abs(line.dot(n))).toBeLessThan(1e-9);
    const swing = v3(SWING_NORMAL);
    expect(swing.length()).toBeCloseTo(1, 6);
    expect(deg(swing.angleTo(n))).toBeCloseTo(SWING_TILT, 6);
    expect(SWING_TILT).toBeLessThanOrEqual(6);
    // His cut line lies in both planes: the blade draws the slice plane's own line on him.
    expect(Math.abs(line.dot(swing))).toBeLessThan(1e-9);
    // Turned toward the player's eye: the eye is in front of him and above the plane's point.
    expect(swing.z).toBeLessThan(0);
    // The hip point: 0.36 m down the line from the plane's point, on his left.
    const hip = v3(HIP_OFF).sub(v3(SLICE.off!));
    expect(hip.length()).toBeCloseTo(HIP_DOWN, 6);
    expect(hip.x).toBeGreaterThan(0.15);
    expect(hip.y).toBeLessThan(-0.25);
    expect(rise.contact).toEqual({ t: HIP, at: 'sternum', off: HIP_OFF, prop: 'katana', socket: 'mono' });
  });

  it('every sound is a catalog id, at the table\'s times (K21)', () => {
    const at = (id: string): number => (rise.cues.find(c => 'sound' in c && c.sound === id) as { t: number } | undefined)?.t ?? NaN;
    expect(at('katana_guard_raise')).toBe(0.24);
    expect(at('gear_rustle')).toBe(0.26);
    // The swing stack peaks on the cut through him (SWING_PEAK), the energy blade's own swing with it.
    expect(at('katana_swing_heavy')).toBeCloseTo(KILL - SWING_PEAK.katana_swing_heavy, 6);
    expect(rise.cues.some(c => 'call' in c && c.call === SHAKE_CALL.energySwing && Math.abs(c.t - at('katana_swing_heavy')) < 1e-9)).toBe(true);
    for (const c of rise.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    const call = (name: string): number => (rise.cues.find(c => 'call' in c && c.call === name) as { t: number } | undefined)?.t ?? NaN;
    expect(call('rise:trailOn')).toBe(CUT);
    expect(call('rise:crescent')).toBe(0.51);
    expect(call('rise:slice')).toBe(KILL);
    expect(call('rise:part')).toBe(PART);
    expect(call('rise:trailOff')).toBe(TRAIL_OFF);
    expect(call(SHAKE_CALL.cast)).toBeCloseTo(SHAKE_AT + 0.17, 9);
    expect(rise.cues.find(c => 'say' in c)).toEqual({ t: 0.05, say: 'victim' });
    expect(rise.cues.find(c => 'shake' in c)).toEqual({ t: KILL, shake: 0.35 });
    expect(rise.cues.find(c => 'kick' in c)).toEqual({ t: KILL, kick: [0.04, 0.02] });
  });

  it('his pose: flare 0 on every key, fists up beside his head, afraid, leaning back; frozen for the precut; still for the last 0.10 s (K11)', () => {
    for (const k of rise.victim) {
      expect(k.shape.flare).toBe(0);
      expect(k.shape.hands).toBe(1);
      expect(k.shape.x!).toBeLessThanOrEqual(0.16);
      // Never a dummy standing dead still: trembling, and once frozen with fear, still shivering.
      expect(k.shape.tremble!).toBeGreaterThanOrEqual(k.t >= FREEZE ? FROZEN_TREMBLE : 1);
      expect(k.shape.tremble!).toBeLessThanOrEqual(2.5);
      expect(k.t).toBeLessThanOrEqual(KILL - 0.1);
    }
    // Afraid and trembling until he freezes as the blade goes back, before the precut.
    expect(rise.victim.filter(k => k.t < FREEZE).every(k => k.shape.tremble! >= 1.8)).toBe(true);
    expect(FREEZE).toBeLessThan(PRECUT_AT);
    expect(FROZEN_TREMBLE).toBeGreaterThan(0);
    const last = rise.victim[rise.victim.length - 1]!;
    expect(last.t).toBe(WIND);
    expect(last.pull).toBe(-0.04);
    expect(last.shape.bend).toBe(-0.1);
    expect(last.shape.head).toBe(-0.2);
    expect(last.shape.tremble).toBe(FROZEN_TREMBLE);
  });

  it('prepares the cut ahead: precut on the kill\'s own plane at the top of the wind-up, 4 frames and more before the kill', () => {
    const at = rise.cues.filter(c => 'call' in c && c.call === 'rise:precut').map(c => c.t);
    expect(at).toEqual([PRECUT_AT]);
    expect(PRECUT_AT).toBeGreaterThanOrEqual(WIND);
    expect(KILL - PRECUT_AT).toBeGreaterThanOrEqual(4 / 60);
    for (let i = 1; i < rise.cues.length; i++) expect(rise.cues[i]!.t).toBeGreaterThanOrEqual(rise.cues[i - 1]!.t);
  });

  it('he stays within gore\'s 2 cm of the precut pose to the kill, so the kill frame takes it (stand and kneel, Trooper and Brute)', () => {
    for (const body of ['stand', 'kneel'] as const) {
      for (const type of ['trooper', 'brute'] as const) {
        const moved = precutDrift(rise, body, PRECUT_AT, KILL, type);
        expect(moved, `${body} ${type}: ${(moved * 100).toFixed(2)} cm`).toBeLessThanOrEqual(KatanaSlice.poseSlack * 0.75);
      }
    }
  });

  it('the eye sinks 0.09 m and more in the wind-up and rises 0.14 m and more through the cut; level again by the shake (9.4, K2, K10)', () => {
    const c = new THREE.Vector3();
    const dropAt = (t: number): number => sampleCamera(rise.camera, t, c).z;
    // Nothing at the end of the glide: the framing is measured there.
    expect(sampleCamera(rise.camera, 0.2, c).length()).toBe(0);
    const sink = dropAt(WIND) - dropAt(0.2);
    expect(sink).toBeGreaterThanOrEqual(0.09);
    expect(dropAt(CUT)).toBe(dropAt(WIND));
    const riseBy = dropAt(CUT) - dropAt(STOP);
    expect(riseBy).toBeGreaterThanOrEqual(0.14);
    // The shoulders turn right with the wind-up and the look follows the blade up and to the left.
    expect(sampleCamera(rise.camera, WIND, c).x).toBeLessThan(0);
    expect(sampleCamera(rise.camera, STOP, c).x).toBeGreaterThan(0);
    expect(sampleCamera(rise.camera, STOP, c).y).toBeGreaterThan(0);
    // It does not move while the blade is still: at the top of the wind-up, and after the cut until the halves part.
    for (const [a, b] of [[WIND, CUT], [STOP, HELD]] as const) {
      const p = sampleCamera(rise.camera, a, new THREE.Vector3());
      for (let t = a; t <= b; t += 0.01) expect(sampleCamera(rise.camera, t, c).distanceTo(p)).toBeLessThan(1e-9);
    }
    for (const t of [SHAKE_AT, 1.2, LENGTH]) expect(sampleCamera(rise.camera, t, c).length()).toBe(0);
    for (const k of rise.camera) expect(k.free ?? 0).toBe(0);
  });

  it('the katana is shown in the right hand at 0.18 and hidden under the screen; both hands wait off the screen', () => {
    expect(rise.props).toEqual([
      { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
      { t: SHAKE_AT + SHAKE.hide, prop: 'katana', hand: 'R', show: false },
    ]);
    // The right hand only waits under the screen: the hook puts it on the hilt.
    for (const k of rise.right) {
      expect('view' in k.at).toBe(true);
      expect((k.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
    }
    expect(rise.right[rise.right.length - 1]!.t).toBeLessThanOrEqual(DRAW);
    // The left hand: waits under the screen, takes the hilt's turned grip while the hands are still out of view, stays on
    // it to the shake, then opens and is under the screen 0.10 s into it.
    const grip = { grip: 'katana', socket: 'gripLturn' };
    const at = (t: number) => rise.left.find(k => Math.abs(k.t - t) < 1e-9)!;
    expect(at(0).at).toEqual({ view: [-0.24, -0.5, -0.3] });
    expect(at(LEFT_FROM).at).toEqual({ view: [-0.24, -0.5, -0.3] });
    expect(at(LEFT_ON).at).toEqual(grip);
    expect(at(LEFT_ON).pose).toBe(HANDS.hilt);
    expect(LEFT_ON).toBeLessThan(WIND);
    expect(rise.left.filter(k => 'grip' in k.at).every(k => (k.at as { socket: string }).socket === 'gripLturn')).toBe(true);
    expect(rise.left.filter(k => 'grip' in k.at).map(k => k.t).some(t => t > SHAKE_AT - 0.01 && t < SHAKE_AT)).toBe(true);
    const last = rise.left[rise.left.length - 1]!;
    expect(last.t).toBeCloseTo(SHAKE_AT + SHAKE.leftOut, 9);
    expect(last.pose).toBe(HANDS.open);
    expect((last.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
    // Each hand's way round on the hilt is fixed for the whole scene, and the shake is told the same.
    expect(TURN).toEqual({ R: false, L: true });
    expect(HOLD).toEqual({ R: false, L: true });
  });
});

describe('the rising split: `through`', () => {
  it('runs through its four keys at the cut\'s times, from rest, never past a key, and arrives still moving', () => {
    expect(through(CUT - 0.1, 1, 2, 3, 5)).toBe(1);
    expect(through(CUT, 1, 2, 3, 5)).toBe(1);
    expect(through(HIP, 1, 2, 3, 5)).toBeCloseTo(2, 9);
    expect(through(KILL, 1, 2, 3, 5)).toBeCloseTo(3, 9);
    expect(through(STOP, 1, 2, 3, 5)).toBe(5);
    expect(through(STOP + 1, 1, 2, 3, 5)).toBe(5);
    let last = 1;
    for (let t = CUT; t <= STOP + 1e-9; t += 0.0005) {
      const x = through(t, 1, 2, 3, 5);
      expect(x).toBeGreaterThanOrEqual(last - 1e-9);
      last = x;
    }
    // From rest: 4 ms in, it has gone less than a hundredth of the way to the first key.
    expect(through(CUT + 0.004, 0, 1, 2, 3)).toBeLessThan(0.01);
    // Still moving at the end (it stops dead): the last millisecond covers as much as the average one.
    expect(5 - through(STOP - 0.001, 1, 2, 3, 5)).toBeGreaterThan((2 / (STOP - KILL)) * 0.001 * 0.9);
    // A key that turns back (the guard's forward coordinate does): no overshoot past the turning key.
    for (let t = CUT; t <= STOP; t += 0.0005) {
      const x = through(t, 0, 1, 0.9, 0.5);
      expect(x).toBeLessThanOrEqual(1 + 1e-9);
      expect(x).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The pose, on the real hands and katana
// ---------------------------------------------------------------------------------------------

/**
 * A man as the scene meets him, measured in the test page at the top of the wind-up (Trooper): the eye, where his sternum
 * is from it, and the look. `stand`: the eye 1.52 m up (0.10 sunk), his sternum 1.30 m up and 1.00 m ahead. `kneel`: the
 * eye 1.27 m up, his sternum 0.83 m up and 0.78 m ahead.
 */
const MAN: Record<'stand' | 'kneel', { eye: number; sternum: number; ahead: number }> = {
  stand: { eye: 1.62, sternum: 1.3, ahead: 1.0 },
  kneel: { eye: 1.37, sternum: 0.83, ahead: 0.78 },
};

/** The world he and the player stand in at `t`, as the core drives the look: the plane in view space, and the way back. */
function world(body: 'stand' | 'kneel', t: number, aim: { yaw: number; pitch: number }) {
  const m = MAN[body];
  const cam = sampleCamera(rise.camera, t, new THREE.Vector3());
  const eye = V(0, m.eye - cam.z, 0);
  const sternum = V(0, m.sternum, -m.ahead);
  if (t < KILL) {
    const b = sternum.clone().sub(eye);
    aim.yaw = Math.atan2(-b.x, -b.z);
    aim.pitch = Math.atan2(b.y, Math.hypot(b.x, b.z));
  }
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(aim.pitch + cam.y, aim.yaw + cam.x, 0, 'YXZ'));
  const inv = q.clone().invert();
  const f = riseFrame();
  // His body axes are the world's here: x his left, y up, z his front (he faces the player, down +Z).
  f.P.copy(sternum.clone().add(v3(SLICE.off!)).sub(eye).applyQuaternion(inv));
  f.E.copy(sternum.clone().add(v3(HIP_OFF)).sub(eye).applyQuaternion(inv));
  f.N.copy(v3(SWING_NORMAL).normalize().applyQuaternion(inv));
  f.B.copy(v3(LINE).normalize().applyQuaternion(inv));
  f.F.set(0, 0, 1).applyQuaternion(inv);
  return { f, toWorld: (p: THREE.Vector3) => p.clone().applyQuaternion(q).add(eye), dirToWorld: (d: THREE.Vector3) => d.clone().applyQuaternion(q) };
}

/** The same at one moment on its own: the look as it was aimed at him before the kill. */
function worldAt(body: 'stand' | 'kneel', t: number) {
  const aim = { yaw: 0, pitch: 0 };
  world(body, Math.min(t, KILL - 1e-6), aim);
  return world(body, t, aim);
}

const mono = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, MONO_ALONG).addScaledVector(p.edge, MONO_EDGE);
const tip = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, TIP_ALONG);

describe('the rising split: the blade in the plane', () => {
  for (const body of ['stand', 'kneel'] as const) {
    it(`${body}: the guard, the blade and the edge lie in the swing plane from the first frame to the stop (law 6), and it never rolls (law 8)`, () => {
      const out = bladePose();
      const aim = { yaw: 0, pitch: 0 };
      for (let t = SHOW; t <= STOP + 0.02; t += 0.004) {
        const { f } = world(body, t, aim);
        risePose(out, t, f, body);
        expect(Math.abs(out.guard.clone().sub(f.P).dot(f.N))).toBeLessThan(1e-6);
        expect(Math.abs(out.dir.dot(f.N))).toBeLessThan(1e-6);
        expect(Math.abs(out.edge.dot(f.N))).toBeLessThan(1e-6);
        expect(Math.abs(out.dir.dot(out.edge))).toBeLessThan(1e-6);
        // Always the same side of the blade toward the same side of the plane: the edge is the normal crossed with the blade.
        expect(out.edge.distanceTo(new THREE.Vector3().crossVectors(f.N, out.dir))).toBeLessThan(1e-6);
      }
    });

    it(`${body}: the contacts are exact: the cutting part on his hip at 0.50, the blade through the middle of his chest at 0.52 (K12)`, () => {
      const out = bladePose();
      const aim = { yaw: 0, pitch: 0 };
      // The hip point lies in the swing plane give or take the plane's tilt across his depth: under 5 mm here.
      const hip = world(body, HIP, aim);
      risePose(out, HIP, hip.f, body);
      expect(mono(out).distanceTo(hip.f.E)).toBeLessThan(0.005);
      const kill = world(body, KILL, aim);
      risePose(out, KILL, kill.f, body);
      const toP = kill.f.P.clone().sub(out.guard);
      const along = toP.dot(out.dir);
      // The blade's line through the plane's point, and the part of the blade that is there.
      expect(toP.clone().addScaledVector(out.dir, -along).length()).toBeLessThan(0.001);
      expect(along).toBeGreaterThanOrEqual(PASS_MIN - 1e-9);
      expect(along).toBeLessThanOrEqual(PASS_MAX + 1e-9);
      expect(along).toBeLessThan(TIP_ALONG);
    });

    it(`${body}: the wind-up, the arc and the stop keep the laws of a cut (K3, K4, K5, K6)`, () => {
      const out = bladePose();
      const aim = { yaw: 0, pitch: 0 };
      const dt = 1 / 240;
      // Where the cut ends, in the world.
      const end = worldAt(body, STOP);
      const rows: { t: number; tip: THREE.Vector3; mono: THREE.Vector3; edge: THREE.Vector3; guard: THREE.Vector3 }[] = [];
      for (let t = SHOW; t <= STOP + 0.05 + 1e-9; t += dt) {
        const w = world(body, t, aim);
        risePose(out, t, w.f, body);
        rows.push({ t, tip: w.toWorld(tip(out)), mono: w.toWorld(mono(out)), edge: w.dirToWorld(out.edge), guard: w.toWorld(out.guard) });
      }
      risePose(out, STOP, end.f, body);
      const endTip = end.toWorld(tip(out));
      // K3: the point goes 0.5 m and more away from where the cut will end, then stands still to the cut.
      let away = 0;
      for (let i = 1; i < rows.length && rows[i]!.t <= CUT; i++) {
        const d = rows[i]!.tip.distanceTo(endTip) - rows[i - 1]!.tip.distanceTo(endTip);
        if (d > 0) away += d;
      }
      expect(away).toBeGreaterThanOrEqual(0.5);
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i]!;
        if (r.t > WIND + dt && r.t <= CUT) expect(r.tip.distanceTo(rows[i - 1]!.tip) / dt).toBeLessThan(0.3);
      }
      // K4: the point travels 1.0 m and more in the arc; the hands 0.3 m and more (law 4); it speeds up into him.
      let path = 0, hands = 0, worstLead = 0;
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i]!, p = rows[i - 1]!;
        if (r.t <= CUT || p.t >= STOP) continue;
        path += r.tip.distanceTo(p.tip);
        hands += r.guard.distanceTo(p.guard);
        // K5: the edge leads, within 15 degrees, wherever the cutting part is moving.
        const v = r.mono.clone().sub(p.mono);
        if (v.length() / dt > 0.5) worstLead = Math.max(worstLead, deg(v.normalize().angleTo(r.edge.clone().add(p.edge).normalize())));
      }
      expect(path).toBeGreaterThanOrEqual(1.0);
      expect(hands).toBeGreaterThanOrEqual(0.3);
      expect(hands).toBeLessThan(path);
      expect(worstLead).toBeLessThanOrEqual(15);
      // K6: past the end the pose does not change at all.
      const a = worldAt(body, STOP);
      const p0 = bladePose(), p1 = bladePose();
      risePose(p0, STOP, a.f, body);
      risePose(p1, STOP + 0.2, a.f, body);
      expect(p1.guard.distanceTo(p0.guard)).toBe(0);
      expect(p1.dir.distanceTo(p0.dir)).toBe(0);
    });

    it(`${body}: it starts under the screen, the point is short of his body at the low guard, and the stop is clear of him`, () => {
      const out = bladePose();
      const aim = { yaw: 0, pitch: 0 };
      const tan = Math.tan(rad(38));
      const start = world(body, SHOW, aim);
      risePose(out, SHOW, start.f, body);
      for (const s of [0, 0.3, 0.6, TIP_ALONG]) expect(inView(out.guard.clone().addScaledVector(out.dir, s), tan, 1.6)).toBe(false);
      // The low guard: the point in front of his skin, not in him.
      const ready = world(body, READY, aim);
      risePose(out, READY, ready.f, body);
      expect(tip(out).sub(ready.f.P).dot(ready.f.F)).toBeGreaterThan(SKIN + 0.03);
      expect(clipAt(out, ready.f)).toBeNull();
      // The top of the wind-up: the blade points down and back (past straight down), away from him.
      const wind = world(body, WIND, aim);
      const key: PlaneKey = { a: 0, b: 0, th: 0 };
      risePose(out, WIND, wind.f, body, key);
      expect(deg(key.th)).toBeLessThan(-90);
      expect(clipAt(out, wind.f)).toBeNull();
      // The stop: high on the left, the blade up, left and away, above him, nothing of it in him.
      const stop = worldAt(body, STOP);
      risePose(out, STOP, stop.f, body, key);
      expect(out.guard.x).toBeLessThan(0);
      expect(out.guard.y).toBeGreaterThan(0);
      expect(out.dir.y).toBeGreaterThan(0.5);
      expect(out.dir.x).toBeLessThan(0);
      expect(out.dir.z).toBeLessThan(0);
      expect(clipAt(out, stop.f)).toBeNull();
      expect(out.guard.length()).toBeLessThan(REACH + 0.06);
    });
  }

  it('a blade inside him is drawn only as far as his skin; clear of him it is drawn whole (K12)', () => {
    const out = bladePose();
    const aim = { yaw: 0, pitch: 0 };
    for (const t of [HIP, 0.51, KILL]) {
      const w = world('stand', t, aim);
      risePose(out, t, w.f, 'stand');
      const s = clipAt(out, w.f)!;
      expect(s).not.toBeNull();
      expect(s).toBeGreaterThan(0.3);
      expect(s).toBeLessThan(TIP_ALONG);
      // The blade's last drawn point is on his skin: `SKIN` in front of the plane's point, along his front.
      const end = out.guard.clone().addScaledVector(out.dir, s);
      expect(end.sub(w.f.P).dot(w.f.F)).toBeCloseTo(SKIN, 6);
    }
    for (const t of [SHOW, READY, WIND, CUT, STOP]) {
      const w = world('stand', t, aim);
      risePose(out, t, w.f, 'stand');
      expect(clipAt(out, w.f), `at ${t}`).toBeNull();
    }
  });

  it('the body\'s own keys: each a wind-up past straight down, a hip angle below the kill\'s, a stop above it', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const t = TUNE[body];
      expect(t.wind.th).toBeLessThan(t.hip);
      expect(t.hip).toBeLessThan(t.kill);
      expect(t.kill).toBeLessThan(t.stop);
      expect(deg(t.stop - t.wind.th)).toBeGreaterThan(100);
      expect(t.fwd).toBeGreaterThanOrEqual(0);
      expect(t.on[1]).toBeGreaterThan(0.2);
    }
  });
});

describe('the rising split on the real arms (K8, K9)', () => {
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
    // rig.ts's elbow poles (not exported there).
    hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, V(0.75, -0.7, 0.1), V(-0.55, -0.85, 0.1));
  });
  afterAll(() => vi.unstubAllGlobals());

  /** The wrist's bend, degrees, as executions/index.ts `wristBend` reads it. */
  const wrist = (side: 'L' | 'R'): number => {
    const arm = hands.arm(side);
    const f = new THREE.Vector3().subVectors(arm.bones[3]!.position, arm.bones[1]!.position).normalize().applyQuaternion(arm.bones[3]!.quaternion.clone().invert());
    return deg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
  };
  const waitP = new THREE.Vector3(), waitQ = new THREE.Quaternion();
  const gripP = new THREE.Vector3(), gripQ = new THREE.Quaternion();
  /**
   * The katana in the hands at a pose, as the scene and the core put them at `t`: the right hand by the kit, locked; the
   * left waiting under the screen, then blended onto the hilt's turned grip between `LEFT_FROM` and `LEFT_ON`.
   */
  const hold = (p: BladePose, t: number): void => {
    hands.own(true);
    hands.setProp('katana', 'R', true);
    if (t >= LEFT_ON) poseKatana(hands, p.guard, p.dir, p.edge, 'two', TURN);
    else {
      poseKatana(hands, p.guard, p.dir, p.edge, 'one', { R: false });
      wristFrame(V(-0.24, -0.5, -0.3), V(0.3, 0.2, -0.9), V(0.2, 0.9, -0.3), waitP, waitQ);
      hands.gripTarget('katana', 'gripLturn', gripP, gripQ);
      const u = THREE.MathUtils.smoothstep(t, LEFT_FROM, LEFT_ON);
      hands.L.position.lerpVectors(waitP, gripP, u);
      hands.L.quaternion.slerpQuaternions(waitQ, gripQ, u);
      hands.L.shown = true;
    }
    hands.solve(0);
  };
  const socket = (name: string): THREE.Matrix4 => {
    const s = hands.prop('katana').sockets[name]!;
    s.updateWorldMatrix(true, false);
    return s.matrixWorld.clone();
  };

  it('the scene\'s katana numbers are the real katana\'s, and both hands are on the hilt, fingers toward the edge (K8)', () => {
    const out = bladePose();
    risePose(out, WIND, world('stand', WIND, { yaw: 0, pitch: 0 }).f, 'stand');
    hold(out, WIND);
    const guard = new THREE.Vector3().setFromMatrixPosition(socket('guard'));
    expect(guard.distanceTo(out.guard)).toBeLessThan(0.001);
    expect(new THREE.Vector3().setFromMatrixPosition(socket('mono')).distanceTo(mono(out))).toBeLessThan(0.001);
    expect(new THREE.Vector3().setFromMatrixPosition(socket('tip')).distanceTo(tip(out))).toBeLessThan(0.001);
    // The right hand the plain way round, the left turned: as the scene locks them.
    expect(hands.propSocket('katana')).toBe('gripR');
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    socket('gripLturn').decompose(p, q, s);
    // K8: the left palm within 1 cm of its place on the hilt (here 1 mm), 15 cm behind the right palm.
    const palm = palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3());
    expect(palm.distanceTo(palmOf(p, q, new THREE.Vector3()))).toBeLessThan(0.001);
    const right = palmOf(hands.R.position, hands.R.quaternion, new THREE.Vector3());
    expect(palm.distanceTo(right)).toBeGreaterThan(0.13);
    expect(palm.distanceTo(right)).toBeLessThan(0.17);
    // Both hands' fingers leave the palm toward the edge.
    expect(V(0, 0, -1).applyQuaternion(hands.L.quaternion).dot(out.edge)).toBeGreaterThan(0.9);
    expect(V(0, 0, -1).applyQuaternion(hands.R.quaternion).dot(out.edge)).toBeGreaterThan(0.9);
    // The left palm is on the hilt's line: within 2 cm of it (the hilt is 3 cm across).
    const pommel = out.guard.clone().addScaledVector(out.dir, -0.27);
    const onLine = new THREE.Line3(out.guard, pommel).closestPointToPoint(palm, true, new THREE.Vector3());
    expect(onLine.distanceTo(palm)).toBeLessThan(0.02);
  });

  it('why the left hand is locked turned: the hilt\'s plain left grip on an upside-down katana bends the wrist past 120 degrees', () => {
    const out = bladePose();
    risePose(out, WIND, world('stand', WIND, { yaw: 0, pitch: 0 }).f, 'stand');
    hands.own(true);
    hands.setProp('katana', 'R', true);
    poseKatana(hands, out.guard, out.dir, out.edge, 'two', { R: false, L: false });
    hands.solve(0);
    expect(wrist('L')).toBeGreaterThan(120);
    hold(out, WIND);
    expect(wrist('L')).toBeLessThan(30);
  });

  for (const body of ['stand', 'kneel'] as const) {
    it(`${body}: wrists 40 degrees or less on every frame, 36 or less held at the top of the wind-up and at the stop; no sleeve end on the screen`, () => {
      const out = bladePose();
      const aim = { yaw: 0, pitch: 0 };
      const tan = Math.tan(rad(38));
      let worstL = 0, worstR = 0;
      for (let t = SHOW; t <= STOP + 0.02; t += 0.004) {
        const w = world(body as Body as 'stand' | 'kneel', t, aim);
        risePose(out, t, w.f, body);
        hold(out, t);
        worstR = Math.max(worstR, wrist('R'));
        worstL = Math.max(worstL, wrist('L'));
        expect(inView(hands.endR.clone(), tan, 1.6), `right sleeve end at ${t.toFixed(3)}`).toBe(false);
        expect(inView(hands.endL.clone(), tan, 1.6), `left sleeve end at ${t.toFixed(3)}`).toBe(false);
        // The two ends of the big cut, each held: the top of the wind-up and the stop (K9 allows 50 at the ends of a big cut).
        if ((t >= WIND && t <= CUT) || t >= STOP) {
          expect(wrist('R'), `right, held at ${t.toFixed(3)}`).toBeLessThanOrEqual(36);
          expect(wrist('L'), `left, held at ${t.toFixed(3)}`).toBeLessThanOrEqual(36);
        }
      }
      expect(worstR).toBeLessThanOrEqual(40);
      expect(worstL).toBeLessThanOrEqual(40);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

function fakeApi(body: 'stand' | 'kneel', energy = false) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  // He stands 1.1 m ahead of the player, facing them (his front is +Z, toward the eye at the origin).
  root.position.set(0, body === 'kneel' ? -0.45 : 0, -1.1);
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(76, 1.6);
  const look = (pitch: number, yaw: number, y: number): void => {
    camera.position.set(0, y, 0);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  };
  look(-0.2, 0, 1.6);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const L = { position: new THREE.Vector3(-0.24, -0.5, -0.3), quaternion: new THREE.Quaternion() };
  const calls: string[] = [];
  const poses: { t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; grip: string; turn?: { R?: boolean; L?: boolean } }[] = [];
  const grip = (z: number): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.position.set(0, 0, z);
    return o;
  };
  const sockets = { gripR: grip(0), gripLturn: grip(0.15) };
  let now = 0;
  const enemy = { alive: true, yaw: 0 };
  const api = {
    energy, body, enemy,
    char: { rig, root, bones } as unknown as CharacterInstance,
    ctx: {
      audio: { play: (id: string) => calls.push(`sound:${id}`) },
      fx: {
        sparks: (_p: unknown, _d: unknown, n: number) => calls.push(`sparks:${n}`),
        bloodHit: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodHit:${n}`),
      },
    },
    point: (_p: string, out: THREE.Vector3) => out.set(0, 1.3, -1),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(enemy.yaw, d, out),
    hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
    prop: () => ({ sockets }),
    crescent: (plane: unknown, _s: unknown, arc: number, radius: number, kind: string) => calls.push(`crescent:${plane === SLICE ? 'slice' : '?'}:${arc}:${radius}:${kind}`),
    flick: (m: number) => calls.push(`flick:${m}`),
    katana: {
      pose: (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: string, turn?: { R?: boolean; L?: boolean }) => {
        poses.push({ t: now, guard: guard.clone(), dir: dir.clone(), edge: edge.clone(), grip, turn });
        // As the kit does: the right wrist goes with the guard (a stand-in frame is enough for the left hand's place).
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
    rise.hooks!.frame!(api, t, 1 / 60);
  };
  const toWorld = (p: THREE.Vector3): THREE.Vector3 => p.clone().applyMatrix4(camera.matrixWorld);
  return { api, enemy, calls, poses, frame, look, L, R, toWorld };
}

describe('the rising split: the hooks', () => {
  it('holds the katana from 0.18 until it is hidden: two-handed from the moment the left hand is on the hilt to the shake, each hand locked', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    f.frame(0.1);
    expect(f.poses).toHaveLength(0);
    for (let t = SHOW; t < SHAKE_AT + SHAKE.hide; t += 1 / 120) f.frame(t);
    expect(f.poses.length).toBeGreaterThan(120);
    for (const p of f.poses) {
      // The shake poses the hilt twice a frame while the left hand is leaving it (once where it was): both one-handed.
      if (p.t < LEFT_ON - 1e-9 || p.t >= SHAKE_AT - 1e-9) {
        expect(p.grip, `at ${p.t}`).toBe('one');
        expect(p.turn).toEqual({ R: false });
      } else {
        expect(p.grip, `at ${p.t}`).toBe('two');
        expect(p.turn).toEqual({ R: false, L: true });
      }
    }
    const n = f.poses.length;
    f.frame(SHAKE_AT + SHAKE.hide + 0.01);
    expect(f.poses).toHaveLength(n);
    rise.hooks!.end!(f.api, false);
  });

  it('keeps the plane he stood in once he is dead: the cut goes on through where he was, and stops', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    for (let t = SHOW; t < KILL; t += 1 / 120) f.frame(t);
    // Killed and thrown about: the bones are no longer where he stood.
    f.enemy.alive = false;
    (f.api.char.root as THREE.Group).position.set(3, -1, 2);
    f.api.char.root.updateMatrixWorld(true);
    const before = f.poses[f.poses.length - 1]!;
    f.frame(KILL + 1 / 120);
    const after = f.poses[f.poses.length - 1]!;
    // Still on its way up and to the left, by a frame's worth, not jumped to wherever the body went.
    expect(after.guard.distanceTo(before.guard)).toBeLessThan(0.25);
    expect(after.guard.y).toBeGreaterThan(before.guard.y);
    rise.hooks!.end!(f.api, false);
  });

  it('the stop is dead still in the world until the halves part, whatever the look does (K6); then the arms give before the flick', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    for (let t = SHOW; t <= STOP + 1e-9; t += 1 / 120) f.frame(t);
    f.frame(STOP + 0.005);
    const at = f.poses[f.poses.length - 1]!;
    const guard0 = f.toWorld(at.guard);
    // The kill's shake and kick turn and move the look.
    f.look(-0.23, 0.03, 1.62);
    f.frame(STOP + 0.03);
    const shaken = f.poses[f.poses.length - 1]!;
    expect(shaken.guard.distanceTo(at.guard)).toBeGreaterThan(0.005);
    expect(f.toWorld(shaken.guard).distanceTo(guard0)).toBeLessThan(1e-6);
    f.look(-0.2, 0, 1.6);
    f.frame(HELD);
    expect(f.toWorld(f.poses[f.poses.length - 1]!.guard).distanceTo(guard0)).toBeLessThan(1e-6);
    const view = f.poses[f.poses.length - 1]!.guard.clone();
    // After that the look comes level and the blade rides with it: the same place on the screen.
    f.look(-0.1, -0.05, 1.58);
    f.frame(HELD + 0.1);
    expect(f.poses[f.poses.length - 1]!.guard.y - view.y).toBeCloseTo(0.034, 2);
    rise.hooks!.end!(f.api, false);
  });

  it('cuts the blade off at his skin only inside the cut, and gives it back whole', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (let t = SHOW; t < CUT; t += 1 / 120) f.frame(t);
    expect(f.calls.every(c => c === 'clip:null')).toBe(true);
    f.calls.length = 0;
    for (let t = HIP; t <= KILL; t += 1 / 240) f.frame(t);
    expect(f.calls.every(c => c === 'clip:cut')).toBe(true);
    f.calls.length = 0;
    f.frame(STOP);
    expect(f.calls).toEqual(['clip:null']);
    f.calls.length = 0;
    rise.hooks!.end!(f.api, false);
    expect(f.calls).toEqual(['clip:null', 'trail:false']);
  });

  it('the shake starts from the stop\'s pose and takes the left hand off the hilt from where it was', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    for (let t = SHOW; t < SHAKE_AT; t += 1 / 120) f.frame(t);
    const stop = f.poses[f.poses.length - 1]!.guard.clone();
    f.L.position.set(-0.24, -0.5, -0.3);
    f.frame(SHAKE_AT);
    // No jump as the shake takes the blade; the left hand is on the hilt (the stand-in's left grip is 15 cm from its right).
    expect(f.poses[f.poses.length - 1]!.guard.distanceTo(stop)).toBeLessThan(1e-9);
    expect(f.L.position.distanceTo(stop)).toBeCloseTo(0.15, 6);
    const onHilt = f.L.position.clone();
    f.L.position.set(-0.24, -0.5, -0.3);
    f.frame(SHAKE_AT + SHAKE.leftOut / 2);
    expect(f.L.position.distanceTo(onHilt.clone().lerp(V(-0.24, -0.5, -0.3), 0.5))).toBeLessThan(1e-6);
    f.L.position.set(-0.24, -0.5, -0.3);
    f.frame(SHAKE_AT + SHAKE.leftOut + 0.01);
    expect(f.L.position.distanceTo(V(-0.24, -0.5, -0.3))).toBeLessThan(1e-9);
    rise.hooks!.end!(f.api, false);
  });

  it('steel: the ribbon, the flash in the slice plane, blood the way the blade went, the jet as the halves part, a bloody blade', () => {
    const f = fakeApi('stand');
    rise.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['rise:trailOn', 'rise:crescent', 'rise:slice', 'rise:part', 'rise:trailOff']) rise.hooks!.cue!(f.api, name);
    rise.hooks!.killed!(f.api);
    expect(f.calls).toEqual([
      'trail:true', 'crescent:slice:2.4:1.2:heavy', 'bloodHit:2', 'sound:katana_split_full', 'sound:blood_spray_jet', 'trail:false', 'blood:1',
    ]);
  });

  it('the energy blade: the flash is a wave, sparks where the blood would be, nothing wet heard (K20)', () => {
    const f = fakeApi('stand', true);
    rise.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['rise:trailOn', 'rise:crescent', 'rise:slice', 'rise:part', 'rise:trailOff']) rise.hooks!.cue!(f.api, name);
    for (const name of [SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) rise.hooks!.cue!(f.api, name);
    expect(f.calls).toContain('crescent:slice:2.4:1.2:wave');
    expect(f.calls).toContain('sparks:18');
    expect(f.calls).toContain('sound:katana_energy_sear');
    expect(f.calls).toContain('beam:0');
    expect(f.calls.some(c => c.startsWith('bloodHit') || c === 'sound:katana_split_full' || c === 'sound:blood_spray_jet' || c === 'sound:blood_drip')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// The whole scene once, on the real EnemyManager, Outpost and damage model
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
  const slices: { point: THREE.Vector3; normal: THREE.Vector3; d: DamageInfo }[] = [];
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(),
    slice: vi.fn((_c: unknown, point: THREE.Vector3, normal: THREE.Vector3, d: DamageInfo) => { slices.push({ point: point.clone(), normal: normal.clone(), d }); }),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true), flickLine: vi.fn() };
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
  let started = -1;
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
  // A hand layer with the katana: enough of E2's for the core and the kit to drive (execution.ts is tested on its own).
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripR: socketStub, gripLturn: socketStub }, parts: {} };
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
  // The katana's scenes are switched off in the game (registry KATANA_EXECUTIONS); this test plays the rising split itself.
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
    return x.startOn(s, 'katanaRise');
  };
  return { ctx, o, x, player, hands, props, katana, log, slices, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the rising split on the real Outpost', () => {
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
      const who = `${surrendered ? 'kneeling' : 'standing'}, ${energy ? 'the energy blade' : 'steel'}`;
      it(`${who}: one slice kill by execute_katanaRise at 0.52 on the table's plane, no slow motion, untouchable, free at 1.50 (K1, K16, K21)`, () => {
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
        expect(g.x.metrics.id).toBe('katanaRise');
        for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
          g.player.takeDamage({ amount: 10 });
          g.frame();
          // K16: the world clock's scale never changes.
          expect(g.ctx.time.scale).toBe(scale);
        }
        expect(hurt).toBe(0);
        expect(kills).toHaveLength(1);
        expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
        expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
        const d = kills[0]!.k.damage;
        expect(d.source).toBe('execute_katanaRise');
        expect(d.type).toBe('slash');
        expect(d.region).toBe('chest');
        // The slice: once, on the table's plane in his own axes, with the parting speeds and the scene's 0.14 s hold.
        expect(g.slices).toHaveLength(1);
        const want = bodyDir(kills[0]!.yaw, SLICE.normal, new THREE.Vector3()).normalize();
        expect(deg(g.slices[0]!.normal.angleTo(want))).toBeLessThan(0.5);
        expect(g.slices[0]!.d.sliceOpts).toEqual({ hold: 0.14, part: 1.2, slide: 0.8 });
        expect(g.slices[0]!.d.vaporize === true).toBe(energy);
        // The katana: shown at 0.18 in the right hand by its grip, hidden under the screen in the shake.
        expect(g.props).toEqual(['katana:R:true:gripR', 'katana:R:false:']);
        expect(g.katana).toContain(`energy:${energy}`);
        expect(g.katana).toContain('trail:true');
        expect(g.katana[g.katana.length - 1]).toBe('trail:false');
        // Steel is bloodied at the kill and clean after the shake; the energy blade takes none (the core refuses it).
        if (energy) {
          expect(g.katana).not.toContain('blood:1');
          expect(g.katana).toContain('beam:0');
        } else {
          expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
          expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
          expect(g.katana).not.toContain('beam:0');
        }
        // Each sound and effect within a frame of its time.
        const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
        const near = (what: string, t: number): void => {
          expect(at(what), what).toBeGreaterThanOrEqual(t - 1e-6);
          expect(at(what), what).toBeLessThan(t + 1 / 60 + 1e-6);
        };
        near('katana_guard_raise', 0.24);
        near('gear_rustle', 0.26);
        near('katana_swing_heavy', KILL - SWING_PEAK.katana_swing_heavy);
        near('fx.slash', 0.51);
        near('camera.addTrauma(0.35)', KILL);
        near('camera.kick(0.04,0.02)', KILL);
        if (energy) {
          near('fx.sparks', KILL);
          near('katana_energy_swing', KILL - SWING_PEAK.katana_swing_heavy);
          near('katana_energy_sear', KILL);
          near('katana_energy_off', SHAKE_AT + SHAKE.lower);
          expect(g.log.some(l => ['katana_split_full', 'blood_spray_jet', 'blood_drip', 'katana_exec_blood_shake'].includes(l.what) || l.what.startsWith('fx.bloodHit'))).toBe(false);
        } else {
          near('fx.bloodHit', KILL);
          near('katana_split_full', KILL);
          near('blood_spray_jet', PART);
          near('katana_exec_blood_shake', SHAKE_AT + SHAKE.whoosh);
          expect(g.log.some(l => l.what === 'katana_energy_swing')).toBe(false);
          near('blood_drip', SHAKE_AT + SHAKE.drip);
          expect(g.log.some(l => l.what.startsWith('fx.sparks'))).toBe(false);
        }
        near('camera.kick(0.008,0.006)', SHAKE_AT + SHAKE.cast);
        // The shake's line: 1.2 m, blood or a scorch.
        expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
        const flick = (g.gore.flickLine as unknown as { mock: { calls: [unknown, unknown, number, string][] } }).mock.calls[0]!;
        expect(flick[2]).toBe(1.2);
        expect(flick[3]).toBe(energy ? 'scorch' : 'blood');
        expect(ends).toHaveLength(1);
        expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
        expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
        expect(g.player.parked).toBe(false);
        expect(g.hands.owns).toBe(false);
      });
    }
  }
});

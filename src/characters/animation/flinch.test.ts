/**
 * How a hit shows on a body that stays on its feet (the gore update's R1): every hit, sideways and down, strong on the struck
 * limb, and never past rest on the way back.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DevFlags } from '../../core/devflags';
import { archetypeById, rigFor } from '../archetypes';
import { HumanoidBone as H, type GoreRegion } from '../rig';
import { HitShape, HumanoidAnimator, palmPoint } from './HumanoidAnimator';
import { HitSpring } from './springs';
import { ContactWave, ImpactRecovery, type ContactProfile } from './impact';
import { postureShape } from './postures';
import { fallPose } from './fall';

const DT = 1 / 60;
/** A shot from in front of a body facing +Z. */
const FRONT = new THREE.Vector3(0, 0, -1);

function body(id: string) {
  const def = archetypeById(id);
  const rig = rigFor(def);
  const root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const severed = new Set<GoreRegion>();
  const anim = new HumanoidAnimator(bones, rig, def, root, severed, bone => severed.has(rig.bones[bone]!.region));
  const step = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(DT, 0);
    }
    root.updateMatrixWorld(true);
  };
  step(90);
  return { rig, root, bones, anim, step, severed };
}

type Body = ReturnType<typeof body>;
it('a directional fall can only own one ordinary stumble and yields to a scripted pose', () => {
  const { anim, step } = body('trooper');
  const fall = fallPose('chest', 0.8, FRONT, new THREE.Vector3(), 0, 1);
  expect(anim.beginFall(fall)).toBe(false);
  anim.play('deathStumble');
  expect(anim.beginFall(fall)).toBe(true);
  step(6);
  anim.play('stagger');
  expect(anim.beginFall(fall)).toBe(false);
  anim.play('deathStumble');
  anim.scriptPosture(postureShape('braced'));
  expect(anim.beginFall(fall)).toBe(false);
});

const worldQ = (b: Body, bone: number) => b.bones[bone]!.getWorldQuaternion(new THREE.Quaternion());
const worldP = (b: Body, bone: number) => b.bones[bone]!.getWorldPosition(new THREE.Vector3());
/** A world direction carried by a bone: where its own `axis` points now. */
const axisOf = (b: Body, bone: number, axis: THREE.Vector3) => axis.clone().applyQuaternion(worldQ(b, bone));

/** Runs `frames` frames after `act` and returns, per frame, what `read` says. */
function trace<T>(b: Body, frames: number, read: () => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < frames; i++) {
    b.step(1);
    out.push(read());
  }
  return out;
}

/** A point on the body's left or right shoulder, at chest height. */
const shoulder = (b: Body, side: 1 | -1) => worldP(b, H.chest).add(new THREE.Vector3(side * 0.16, 0.1, 0.1));

afterEach(() => {
  DevFlags.flinch = true;
});

describe('recovering from a physics-led hit', () => {
  it('keeps the early turn, lower-body load and material response distinct at different frame rates', () => {
    function run(hz: number, kind: ContactProfile['kind']) {
      const wave = new ContactWave();
      wave.push(kind, 'chest', 1, 0.75, 0, -1, 1);
      expect(wave.shoulder.y).toBe(0);
      let twist = 0, sink = 0, turnAt = 0, sinkAt = 0;
      for (let i = 1; i < 3 * hz; i++) {
        wave.step(1 / hz);
        if (wave.shoulder.y > twist) { twist = wave.shoulder.y; turnAt = i / hz; }
        if (-wave.load.y > sink) { sink = -wave.load.y; sinkAt = i / hz; }
      }
      expect(turnAt).toBeLessThan(0.05);
      expect(sinkAt - turnAt).toBeGreaterThan(0.05);
      expect(wave.shoulder.active || wave.load.active).toBe(false);
      return { twist, sink };
    }
    const hit = run(120, 'bullet');
    expect(run(30, 'bullet').twist).toBeCloseTo(hit.twist, 1);
    expect(run(60, 'bullet').sink).toBeCloseTo(hit.sink, 3);
    expect(run(60, 'plate').sink).toBeLessThan(hit.sink / 2);
    expect(run(60, 'slash').twist).toBeGreaterThan(hit.twist * 1.3);
    expect(run(60, 'melee').sink).toBeGreaterThan(hit.sink * 1.25);
  });

  it('absorbs simultaneous contacts and reverses a moving shoulder without a pose jump', () => {
    const wave = new ContactWave();
    for (let i = 0; i < 40; i++) wave.push('pellet', 'chest', 1, -1, 0, -1, 1);
    wave.step(1 / 30);
    const before = wave.shoulder.y;
    expect(before).toBeLessThan(-0.2);
    expect(before).toBeGreaterThanOrEqual(-0.37);
    for (let i = 0; i < 10; i++) wave.push('pellet', 'chest', 1, 1, 0, -1, 1);
    expect(wave.shoulder.y).toBe(before);
    wave.step(1 / 30);
    expect(wave.shoulder.y).toBeGreaterThan(0);
    expect(Math.abs(wave.load.y)).toBeLessThanOrEqual(0.034);
    wave.clear();
    expect(wave.shoulder.active || wave.load.active).toBe(false);
  });

  it('uses the struck side of the skin, waits through contact, catches with one foot and walks it back', () => {
    for (const side of [1, -1]) {
      const b = body('trooper');
      const foot = side > 0 ? H.footL : H.footR, other = side > 0 ? H.footR : H.footL;
      const ankle = worldP(b, foot), planted = worldP(b, other);
      const at = shoulder(b, side > 0 ? -1 : 1);
      b.anim.braceImpact(H.chest, FRONT, 1.05, at, { kind: 'bullet', lateral: 0.105 * side });
      b.step(3);
      expect(worldP(b, foot).distanceTo(ankle)).toBeLessThan(0.015);
      b.step(5);
      expect(worldP(b, foot).y).toBeGreaterThan(ankle.y + 0.03);
      expect(worldP(b, other).distanceTo(planted)).toBeLessThan(0.02);
      b.step(11);
      expect(worldP(b, foot).z).toBeLessThan(ankle.z - 0.1);
      b.step(60);
      expect(worldP(b, foot).distanceTo(ankle)).toBeLessThan(0.02);
    }
  });

  it.each([30, 60, 120])('steps earlier and farther with the unloaded foot only on a large forecast at %i Hz', hz => {
    const run = (distance: number) => {
      const b = body('trooper');
      const landings: number[] = [];
      b.anim.onFootstep = (_x, _y, z) => landings.push(z);
      b.anim.braceImpact(H.chest, FRONT, 1.05, shoulder(b, 1), { kind: 'bullet', lateral: 0.1 });
      let elapsed = 0;
      while (!landings.length && elapsed < 0.32) {
        b.anim.predictBalance(0, -distance, 0, -distance * 2, 0.92, 1 / hz);
        b.anim.update(1 / hz, 0);
        elapsed += 1 / hz;
      }
      return { side: b.anim.catchingStep, z: landings[0]!, elapsed };
    };
    const light = run(0.04), heavy = run(0.31);
    expect(light.side).toBe(1);
    expect(heavy.side).toBe(-1);
    expect(heavy.elapsed).toBeLessThan(light.elapsed);
    expect(heavy.z).toBeLessThan(light.z - 0.07);
  });

  it('steers once in flight, keeps the original tread at a ledge and leaves the probe reversible', () => {
    function run(steer: boolean, blocked: boolean) {
      const b = body('trooper');
      const plants: number[] = [];
      b.anim.onFootstep = x => plants.push(x);
      b.anim.braceImpact(H.chest, FRONT, 1.05, shoulder(b, 1), { kind: 'bullet', lateral: 0.1 });
      for (let i = 0; i < 15; i++) {
        if (blocked && i === 4) b.anim.stepSupport = () => NaN;
        b.anim.predictBalance(steer && i >= 4 ? 0.35 : 0, -0.29, 0, 0, 0.1, DT);
        b.anim.update(DT, 0, true);
        b.step(1);
      }
      expect(plants).toHaveLength(1);
      return plants[0]!;
    }
    const straight = run(false, false);
    expect(run(true, false)).toBeGreaterThan(straight + 0.035);
    expect(run(true, true)).toBeCloseTo(straight);
  });

  it('keeps a shove in world space across a turn and transfers only after the new sole takes weight', () => {
    const b = body('trooper');
    b.root.rotation.y = Math.PI / 2;
    b.step(60);
    const plants: THREE.Vector3[] = [];
    b.anim.onFootstep = (x, y, z) => plants.push(new THREE.Vector3(x, y, z));
    b.anim.braceImpact(H.chest, FRONT, 1.05, shoulder(b, 1), { kind: 'bullet' });
    for (let i = 0; i < 32; i++) {
      // Despite loading the right leg, a lateral step to the right must use it.
      if (i < 8) b.root.position.z += 0.017;
      // The first solver sample arrives one frame after the shove.
      if (i) b.anim.predictBalance(0, 0.34, 0, 0.3, 0.05, DT);
      b.anim.stepLoaded(i >= 14, false);
      b.step(1);
      if (i === 13) {
        expect(b.anim.catchingStep).toBe(-1);
        expect(plants).toHaveLength(1);
        expect(plants[0]!.z).toBeGreaterThan(0.34);
      }
    }
    expect(plants).toHaveLength(2);
    expect(plants[1]!.z).toBeGreaterThan(0);
    expect(plants[1]!.z).toBeLessThan(plants[0]!.z - 0.14);
  });

  it('routes an unstable moving stagger into the stride planner without a standing catch', () => {
    const b = body('trooper');
    b.anim.stumble(FRONT, 0.7, H.chest);
    for (let i = 0; i < 10; i++) {
      b.root.position.z -= 2 * DT;
      b.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true });
      b.anim.update(DT, 0);
      b.anim.predictBalance(0.23, -0.19, 0.7, -0.3, 0.8, DT);
    }
    expect(b.anim.adjustingFooting).toBe(true);
    expect(b.anim.catchingStep).toBe(0);
    b.step(120);
    expect(b.anim.adjustingFooting).toBe(false);
  });

  it('returns control to the walking gait even with fresh balance samples', () => {
    const b = body('trooper');
    b.anim.braceImpact(H.chest, FRONT, 1.05, shoulder(b, 1), { kind: 'bullet' });
    expect(b.anim.catchingStep).toBe(1);
    b.anim.setLocomotion({ speed: 0.8, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    for (let i = 0; i < 6; i++) {
      b.root.position.z += 0.8 * DT;
      b.anim.predictBalance(0, 0.34, 0, 0.3, 0.05, DT);
      b.anim.update(DT, 0);
    }
    expect(b.anim.catchingStep).toBe(0);
  });

  it('a sustained load catches with the trailing foot only after the first has landed', () => {
    for (const mode of ['repeat','reverse','burst','ledge','script','reset']) {
      const b = body('trooper');
      const left = worldP(b, H.footL), right = worldP(b, H.footR);
      const step = (d: THREE.Vector3) => b.anim.braceImpact(H.chest, d, 1.09, shoulder(b,1), { kind:'bullet', lateral:0.112 });
      step(FRONT);
      if (mode !== 'burst') b.step(7);
      step(mode === 'reverse' ? FRONT.clone().negate() : FRONT);
      if (mode === 'ledge') b.anim.stepSupport = () => NaN;
      if (mode === 'script') b.anim.scriptPosture(postureShape('stand'));
      if (mode === 'reset') b.anim.reset();
      let lift = 0, along = 0, both = 0;
      for (let i = 0; i < 32; i++) {
        b.step(1);
        const l = worldP(b,H.footL), r = worldP(b,H.footR);
        lift = Math.max(lift,r.y-right.y);
        if (Math.abs(r.z-right.z)>Math.abs(along)) along = r.z-right.z;
        both = Math.max(both,Math.min(l.y-left.y, r.y-right.y));
      }
      if (mode === 'repeat' || mode === 'reverse') {
        expect(lift,mode).toBeGreaterThan(0.048);
        expect(along * (mode === 'reverse' ? 1 : -1),mode).toBeGreaterThan(0.10);
        expect(both).toBeLessThan(0.035);
      } else expect(lift,mode).toBeLessThan(0.035);
      b.step(85);
      expect(worldP(b,H.footR).distanceTo(right)).toBeLessThan(0.025);
    }
  });

  it('declines a missing floor and yields to scripts, a plate stop and the comparison switch', () => {
    const old = DevFlags.catchBalance;
    try {
      for (const reason of ['ledge', 'missing', 'script', 'plate', 'disabled', 'burn']) {
        const b = body('trooper');
        const before = worldP(b, H.footL);
        if (reason === 'ledge') b.anim.groundAt = () => -0.65;
        if (reason === 'missing') b.anim.groundAt = () => NaN;
        DevFlags.catchBalance = reason !== 'disabled';
        const kind = reason === 'plate' ? 'plate' : reason === 'burn' ? 'fire' : 'bullet';
        b.anim.braceImpact(H.chest, FRONT, 1.05, shoulder(b, 1), { kind });
        b.step(1);
        // The script owns a standing pose. A kneeling script would move this ankle itself.
        if (reason === 'script') b.anim.scriptPosture(postureShape('stand'), 14);
        b.step(9);
        expect(worldP(b, H.footL).distanceTo(before), reason).toBeLessThan(0.025);
      }
    } finally {
      DevFlags.catchBalance = old;
    }
  });

  it('peaks in order, limits a volley and settles independently of frame rate', () => {
    function sample(rate: number) {
      const r = new ImpactRecovery();
      for (let i = 0; i < 24; i++) r.hit(1, -1, -1, 0.85);
      expect(r.snap.x).toBe(0);
      let fast = 0, slow = 0, atFast = 0, atSlow = 0;
      for (let i = 1; i <= rate * 3; i++) {
        r.step(1 / rate);
        if (r.snap.x > fast) { fast = r.snap.x; atFast = i / rate; }
        if (r.settle.x > slow) { slow = r.settle.x; atSlow = i / rate; }
        expect(Math.abs(r.snap.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(r.settle.z)).toBeLessThanOrEqual(1);
      }
      expect(atFast).toBeLessThan(0.08);
      expect(atSlow - atFast).toBeGreaterThan(0.06);
      expect(r.snap.active || r.settle.active).toBe(false);
      return [fast, slow];
    }
    const low = sample(30), high = sample(120);
    expect(low[0]).toBeCloseTo(high[0]!, 1);
    expect(low[1]).toBeCloseTo(high[1]!, 1);
  });

  it('drops the support wrist early, then leaves scripted poses entirely to the scene', () => {
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.43);
    const was = DevFlags.followThrough;
    const sample = (enabled: boolean, scene: boolean) => {
      DevFlags.followThrough = enabled;
      const b = body('trooper');
      b.anim.setGrip({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });
      b.step(30);
      if (scene) b.anim.scriptPosture(postureShape('braced'), 14);
      const p = shoulder(b, 1);
      const before = worldP(b, H.handL);
      b.anim.braceImpact(H.chest, FRONT, 1.05, p);
      expect(worldP(b, H.handL).distanceTo(before)).toBe(0);
      b.step(8);
      return worldP(b, H.handL);
    };
    try {
      expect(sample(true, false).y).toBeLessThan(sample(false, false).y - 0.05);
      expect(sample(true, true).distanceTo(sample(false, true))).toBeLessThan(1e-6);
    } finally {
      DevFlags.followThrough = was;
      rng.mockRestore();
    }
  });
});

describe('the spring a hit rides on', () => {
  it('bounds simultaneous hits and stays consistent across frame rates', () => {
    for (const fps of [30, 60, 90, 144, 240]) {
      const s = new HitSpring(17, 8.5, 0.65);
      for (let i = 0; i < 24; i++) s.hit(0.22, -0.33, 0, 0.7);
      let peak = 0;
      for (let i = 0; i < fps * 2; i++) {
        s.step(1 / fps);
        peak = Math.max(peak, s.x);
        expect(s.y).toBeCloseTo(-s.x, 5);
        expect(s.x).toBeGreaterThanOrEqual(0);
      }
      expect(peak).toBeGreaterThan(0.66);
      expect(peak).toBeLessThanOrEqual(0.7);
      expect(s.x).toBeLessThan(0.01);
    }
  });

  it('reaches the peak it was asked for within five frames and never crosses rest on the way back', () => {
    for (const [out, back, ratio] of [[17, 8.5, 0.65], [20, 10, 0.6], [15, 7, 0.55], [10, 5.5, 0.6], [14, 7, 0.7]] as const) {
      const s = new HitSpring(out, back, ratio);
      s.hit(0.4, -0.3, 0, 1);
      let peak = 0, at = 0, low = Infinity, high = -Infinity;
      for (let i = 1; i <= 180; i++) {
        s.step(DT);
        if (s.x > peak) { peak = s.x; at = i; }
        low = Math.min(low, s.x);
        high = Math.max(high, s.y);
      }
      expect(peak, `${out}`).toBeGreaterThan(0.4 * 0.85);
      expect(peak, `${out}`).toBeLessThan(0.4 * 1.15);
      expect(at, `${out}`).toBeLessThanOrEqual(out >= 14 ? 6 : 9);
      // Past rest the other way: none. The plain spring at half its damping rang past by a seventh.
      expect(low, `${out}`).toBeGreaterThan(-0.002);
      expect(high, `${out}`).toBeLessThan(0.002);
      expect(Math.abs(s.x) + Math.abs(s.y), `${out}`).toBeLessThan(0.01);
    }
  });

  it('is held to its limit by one hard kick and by a stream of them', () => {
    const one = new HitSpring(17, 8.5, 0.65);
    one.hit(3, 0, 0, 0.7);
    const many = new HitSpring(17, 8.5, 0.65);
    let worst = 0, far = 0;
    for (let i = 0; i < 180; i++) {
      // 800 rounds a minute.
      if (i % 5 === 0 && i < 120) many.hit(0.5, 0, 0, 0.7);
      one.step(DT);
      many.step(DT);
      worst = Math.max(worst, one.x);
      far = Math.max(far, many.x);
    }
    expect(worst).toBeLessThan(0.7 * 1.15);
    expect(far).toBeLessThan(0.7 * 1.15);
    expect(far).toBeGreaterThan(0.4);
  });
});

describe('recovery after physics hands the pose back', () => {
  for (const kind of ['prone', 'supine'] as const) {
    it(`spends hidden time only once on a ${kind} rise, including a follow-up hit's catch-up`, () => {
      const visible = body('trooper'), hidden = body('trooper');
      hidden.anim.update(0.2, 3);
      for (const b of [visible, hidden]) {
        b.anim.poseGetUpAt(kind, 0, new THREE.Vector3(), 1);
        b.anim.getUp(kind, 1, 0); // Isolate clip timing from each body’s randomized shake.
        b.step(1);
      }
      const compare = () => {
        expect(worldP(hidden, H.hips).distanceTo(worldP(visible, H.hips))).toBeLessThan(0.001);
        expect(worldQ(hidden, H.chest).angleTo(worldQ(visible, H.chest))).toBeLessThan(0.001);
      };
      compare();
      for (let i = 0; i < 18; i++) hidden.anim.update(DT, 3);
      visible.step(18);
      hidden.anim.catchUp();
      compare();
      for (let i = 0; i < 8; i++) hidden.anim.update(DT, 3);
      hidden.step(1);
      visible.step(9);
      compare();
    });
  }
});

describe('a hit on a body that stays on its feet', () => {
  it('does not spend skipped frames on a new buckle or catch step during a ragdoll handoff', () => {
    for (const bone of [H.chest, H.footL]) {
      const b = body('trooper');
      b.anim.update(0.2, 3);
      const hips = worldP(b, H.hips), foot = worldP(b, H.footL);
      b.anim.flinch(bone, FRONT, 1.6, shoulder(b, 1));
      b.anim.catchUp();
      expect(worldP(b, H.hips).distanceTo(hips)).toBeLessThan(0.01);
      expect(worldP(b, H.footL).distanceTo(foot)).toBeLessThan(0.01);
      b.step(5);
      expect(worldP(b, H.hips).distanceTo(hips)).toBeGreaterThan(0.025);
    }
  });

  it('cancels the reload pose when the grip hand alone is lost', () => {
    const b = body('trooper');
    b.anim.setGrip({ socketPos: new THREE.Vector3(), socketRot: new THREE.Quaternion(), foregrip: null });
    b.anim.setCarry({ reload: { kind: 'mag', at: [0, 0, 0] } });
    expect(b.anim.reload(1)).toBe(true);
    b.severed.add('handR');
    b.step(1);
    expect(b.anim.reloading).toBe(false);
    expect(b.anim.reload(1)).toBe(false);
  });

  it('poses a fresh hit immediately at either reduced detail level, even on a skipped frame', () => {
    for (const lod of [1, 2]) {
      for (let offset = 0; offset < 4; offset++) {
        const b = body('trooper');
        b.step(offset);
        const rest = worldQ(b, H.chest);
        b.anim.flinch(H.chest, FRONT, 1, shoulder(b, 1));
        b.anim.update(DT, lod);
        expect(worldQ(b, H.chest).angleTo(rest)).toBeGreaterThan(0.09);
      }
    }
  });

  it('reads a rear-facing body correctly after physics writes the root quaternion', () => {
    const b = body('trooper');
    b.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    b.anim.resetFeet();
    b.step(60);
    const start = worldP(b, H.hips);
    b.anim.flinch(H.chest, new THREE.Vector3(0, 0, 1), 1, shoulder(b, -1));
    b.step(4);
    expect(worldP(b, H.hips).z - start.z).toBeGreaterThan(0.025);
    expect(worldP(b, H.footL).x).toBeLessThan(worldP(b, H.footR).x);
  });

  it('shifts away from broadside hits and catches with the outside foot', () => {
    for (const side of [1, -1]) {
      const b = body('trooper');
      const foot = side > 0 ? H.footL : H.footR;
      const start = worldP(b, foot), head = worldP(b, H.head);
      b.anim.flinch(H.chest, new THREE.Vector3(side, 0, 0), 1.6, shoulder(b, side > 0 ? -1 : 1));
      b.step(5);
      expect((worldP(b, H.head).x - head.x) * side).toBeGreaterThan(0.12);
      b.step(7);
      expect((worldP(b, foot).x - start.x) * side).toBeGreaterThan(0.12);
      expect(Math.abs(worldP(b, foot).z - start.z)).toBeLessThan(0.06);
    }
  });

  it('treats a hand as part of its arm, and a boot as part of its leg', () => {
    for (const side of [1, -1]) {
      const b = body('husk');
      const hand = side > 0 ? H.handL : H.handR;
      const arm = side > 0 ? H.upperArmL : H.upperArmR;
      const rest = b.bones[arm]!.quaternion.clone();
      b.anim.flinch(hand, FRONT, 1, worldP(b, hand));
      b.step(5);
      expect(b.bones[arm]!.quaternion.angleTo(rest)).toBeGreaterThan(0.4);
      const c = body('trooper');
      const foot = side > 0 ? H.footL : H.footR;
      const head = worldP(c, H.head);
      c.anim.flinch(foot, FRONT, 1, worldP(c, foot));
      c.step(7);
      expect((worldP(c, H.head).x - head.x) * side).toBeGreaterThan(0.08);
    }
  });

  it('moves nothing on the frame it lands', () => {
    // Gore reads a jump in the pose as speed if the same burst kills (gore.md, "Nothing a hit does to the animation may land in one frame").
    const b = body('trooper');
    const before = b.bones.map(x => x.quaternion.clone());
    const hips = b.bones[H.hips]!.position.clone();
    for (const [bone, region] of [[H.chest, 'chest'], [H.upperArmL, 'arm'], [H.thighR, 'leg'], [H.head, 'head']] as const) {
      b.anim.flinch(bone, FRONT, 1.2, shoulder(b, 1));
      void region;
    }
    b.anim.update(1e-4, 0);
    b.bones.forEach((x, i) => expect(x.quaternion.angleTo(before[i]!), b.rig.bones[i]!.name).toBeLessThan(0.02));
    expect(b.bones[H.hips]!.position.distanceTo(hips)).toBeLessThan(0.002);
  });

  it('turns the struck shoulder back with the round and drops it, from the first frames', () => {
    for (const side of [1, -1] as const) {
      const b = body('trooper');
      const rest = { fwd: axisOf(b, H.chest, new THREE.Vector3(0, 0, 1)), left: axisOf(b, H.chest, new THREE.Vector3(1, 0, 0)) };
      b.anim.flinch(H.chest, FRONT, 1.05, shoulder(b, side));
      const t = trace(b, 60, () => ({ fwd: axisOf(b, H.chest, new THREE.Vector3(0, 0, 1)), left: axisOf(b, H.chest, new THREE.Vector3(1, 0, 0)) }));
      // The chest's front turns toward the struck side (that shoulder goes back), and the line across the shoulders dips on it.
      const turn = t.map(p => (p.fwd.x - rest.fwd.x) * side);
      const dip = t.map(p => -(p.left.y - rest.left.y) * side);
      expect(Math.max(...turn), `side ${side}`).toBeGreaterThan(0.25);
      expect(Math.max(...dip), `side ${side}`).toBeGreaterThan(0.15);
      // Seen by the second frame, at its most within six, and never the other way.
      expect(turn[1]!).toBeGreaterThan(0.08);
      expect(turn.indexOf(Math.max(...turn))).toBeLessThan(6);
      expect(Math.min(...turn)).toBeGreaterThan(-0.01);
      expect(Math.min(...dip)).toBeGreaterThan(-0.01);
      // And it is over: back within a twentieth of a radian by a second.
      expect(Math.abs(turn[59]!)).toBeLessThan(0.05);
    }
  });

  it('goes to one side and then the other for rounds down the middle', () => {
    const b = body('trooper');
    const sides: number[] = [];
    for (let i = 0; i < 4; i++) {
      const rest = axisOf(b, H.chest, new THREE.Vector3(0, 0, 1)).x;
      b.anim.flinch(H.chest, FRONT, 1.05, worldP(b, H.chest));
      b.step(4);
      sides.push(Math.sign(axisOf(b, H.chest, new THREE.Vector3(0, 0, 1)).x - rest));
      b.step(120);
    }
    expect(sides).toEqual([sides[0], -sides[0]!, sides[0], -sides[0]!]);
  });

  it('sends the pellets of one shell the same way', () => {
    const lean = (pellets: number) => {
      const b = body('brute');
      const rest = worldQ(b, H.chest);
      for (let i = 0; i < pellets; i++) b.anim.flinch(H.chest, FRONT, 0.5, worldP(b, H.chest));
      return Math.max(...trace(b, 30, () => worldQ(b, H.chest).angleTo(rest)));
    };
    expect(lean(2)).toBeGreaterThan(lean(1) * 1.6);
  });

  it('throws a struck arm back 20 to 40 degrees and leaves the other alone', () => {
    // The owner's answer (plan 10a.1): the strong end, on every round. An SMG round on a Trooper is size 1.05.
    const b = body('husk');
    const rest = { l: worldQ(b, H.upperArmL), r: worldQ(b, H.upperArmR), fore: b.bones[H.foreArmL]!.quaternion.clone() };
    b.anim.flinch(H.upperArmL, FRONT, 1.05, worldP(b, H.foreArmL));
    const t = trace(b, 70, () => ({ l: worldQ(b, H.upperArmL).angleTo(rest.l), r: worldQ(b, H.upperArmR).angleTo(rest.r), elbow: b.bones[H.foreArmL]!.quaternion.angleTo(rest.fore) }));
    const swing = Math.max(...t.map(p => p.l));
    expect(swing).toBeGreaterThan((20 * Math.PI) / 180);
    expect(swing).toBeLessThan((60 * Math.PI) / 180);
    // The other arm rides on the trunk's twist and no more.
    expect(Math.max(...t.map(p => p.r))).toBeLessThan(swing * 0.75);
    // The elbow folds after the upper arm: its peak comes later.
    const elbow = t.map(p => p.elbow);
    expect(Math.max(...elbow)).toBeGreaterThan(0.12);
    expect(elbow.indexOf(Math.max(...elbow))).toBeGreaterThan(t.map(p => p.l).indexOf(swing));
    expect(t[69]!.l).toBeLessThan(0.08);
  });

  it('holds a gun hand tighter than a free one', () => {
    const armed = body('trooper');
    armed.anim.setGrip({ socketPos: new THREE.Vector3(), socketRot: new THREE.Quaternion(), foregrip: null });
    armed.step(30);
    const free = body('trooper');
    const swing = (b: Body) => {
      const rest = worldQ(b, H.upperArmR);
      b.anim.flinch(H.upperArmR, FRONT, 1.05, worldP(b, H.foreArmR));
      return Math.max(...trace(b, 30, () => worldQ(b, H.upperArmR).angleTo(rest)));
    };
    const a = swing(armed), f = swing(free);
    expect(a).toBeLessThan(f * 0.9);
    expect(a).toBeGreaterThan(f * 0.5);
  });

  it('gives at the knee of a struck leg and leans the body over it', () => {
    for (const side of [1, -1] as const) {
      const b = body('trooper');
      const rest = { hips: worldP(b, H.hips), head: worldP(b, H.head) };
      b.anim.flinch(side > 0 ? H.thighL : H.thighR, FRONT, 1.05, worldP(b, side > 0 ? H.shinL : H.shinR));
      const t = trace(b, 80, () => ({ hips: worldP(b, H.hips), head: worldP(b, H.head) }));
      // The hips sink at least 4 cm and the head goes to the struck side at least 8 cm.
      expect(Math.max(...t.map(p => rest.hips.y - p.hips.y)), `side ${side}`).toBeGreaterThan(0.04);
      expect(Math.max(...t.map(p => (p.head.x - rest.head.x) * side)), `side ${side}`).toBeGreaterThan(0.08);
      // Its feet are where they were: a knee dipping, not a body sliding.
      expect(worldP(b, side > 0 ? H.footL : H.footR).y).toBeLessThan(0.2);
    }
  });

  it('snaps the head on a hit to it and hardly moves the trunk', () => {
    const b = body('trooper');
    const rest = { head: b.bones[H.head]!.quaternion.clone(), chest: worldQ(b, H.chest) };
    const at = worldP(b, H.head).add(new THREE.Vector3(0.08, 0.05, 0.1));
    b.anim.flinch(H.head, FRONT, 1.05, at);
    const t = trace(b, 60, () => ({ head: b.bones[H.head]!.quaternion.angleTo(rest.head), chest: worldQ(b, H.chest).angleTo(rest.chest) }));
    const head = Math.max(...t.map(p => p.head));
    expect(head).toBeGreaterThan(0.2);
    expect(Math.max(...t.map(p => p.chest))).toBeLessThan(head);
  });

  it('moves a Brute less than a Trooper, and still six degrees', () => {
    const lean = (id: string) => {
      const b = body(id);
      const rest = worldQ(b, H.chest);
      b.anim.flinch(H.chest, FRONT, 1.05, shoulder(b, 1));
      return Math.max(...trace(b, 30, () => worldQ(b, H.chest).angleTo(rest)));
    };
    const brute = lean('brute'), trooper = lean('trooper');
    expect(brute).toBeLessThan(trooper * 0.85);
    expect(brute).toBeGreaterThan((6 * Math.PI) / 180);
  });

  it('is leaned to a limit and held there by held fire, and comes back when it stops', () => {
    const b = body('trooper');
    const rest = worldQ(b, H.chest);
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      if (i % 5 === 0) b.anim.flinch(H.chest, FRONT, 1.2, shoulder(b, i % 10 === 0 ? 1 : -1));
      b.step(1);
      worst = Math.max(worst, worldQ(b, H.chest).angleTo(rest));
    }
    expect(worst).toBeLessThan(HitShape.trunkMax * 1.6);
    b.step(120);
    expect(worldQ(b, H.chest).angleTo(rest)).toBeLessThan(0.08);
  });

  it('is the nod from before the update with the switch off', () => {
    DevFlags.flinch = false;
    const b = body('trooper');
    const rest = { chest: worldQ(b, H.chest), arm: worldQ(b, H.upperArmL) };
    b.anim.flinch(H.upperArmL, FRONT, 1.05, worldP(b, H.foreArmL));
    const t = trace(b, 40, () => ({ chest: worldQ(b, H.chest).angleTo(rest.chest), arm: worldQ(b, H.upperArmL).angleTo(rest.arm) }));
    expect(Math.max(...t.map(p => p.arm))).toBeLessThan(0.12);
  });
});

describe('a hand to the wound, and a hurt posture', () => {
  const dist = (b: Body, bone: number, to: THREE.Vector3) => worldP(b, bone).distanceTo(to);

  it('borrows a wound hand for balance, then resumes the hold without taking the primary grip', () => {
    const b = body('trooper');
    b.anim.setGrip({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });
    b.step(30);
    b.anim.holdWound(H.chest, shoulder(b, 1), 0.75);
    b.step(15);
    expect(b.anim.woundHand).toBe(H.handL);
    expect(b.anim.canPlantHand(1)).toBe(false);
    b.anim.needsSupport = true;
    expect(b.anim.canPlantHand(1)).toBe(true);
    expect(b.anim.canPlantHand(-1)).toBe(false);
    b.anim.balancePlant = { side: 1, blend: 1, load: 0.5, lift: 0, point: new THREE.Vector3(0.4, 1, 0.3), grip: new THREE.Quaternion() };
    b.step(35);
    expect(b.anim.woundHand).toBe(-1);
    b.anim.balancePlant = null;
    b.anim.needsSupport = false;
    b.step(15);
    expect(b.anim.woundHand).toBe(H.handL);
    b.step(30);
    expect(b.anim.woundHand).toBe(-1);
  });

  it('puts the palm against a frontal chest hold and retires the contact for a scene', () => {
    const b = body('trooper');
    b.anim.setGrip({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });
    b.step(30);
    const chest = b.bones[H.chest]!;
    const local = new THREE.Vector3(0.06, 0.12, 0.15);
    b.anim.holdWound(H.chest, chest.localToWorld(local.clone()), 1.5, 0.2);
    b.step(10);
    expect(b.anim.woundHand).toBe(-1);
    b.step(45);
    expect(b.anim.woundHand).toBe(H.handL);
    const palm = palmPoint(b.bones[H.handL]!, 1, b.rig.height, new THREE.Vector3());
    expect(palm.distanceTo(chest.localToWorld(local))).toBeLessThan(0.032);
    expect(b.anim.leavingWound).toBe(-1);
    b.step(58);
    expect(b.anim.woundHand).toBe(-1);
    expect(b.anim.leavingWound).toBe(H.handL);
    b.anim.scriptPosture(postureShape('braced'));
    expect(b.anim.woundHand).toBe(-1);
    expect(b.anim.leavingWound).toBe(-1);
  });

  it('lets the flinch go first when asked to wait, then puts a hand on the wound', () => {
    const b = body('husk');
    const wound = worldP(b, H.spine).add(new THREE.Vector3(0.05, 0.05, 0.12));
    const before = Math.min(dist(b, H.handL, wound), dist(b, H.handR, wound));
    b.anim.holdWound(H.spine, wound, 1.5, 0.2);
    b.step(10);
    // A sixth of a second in, neither hand has started for it.
    expect(Math.min(dist(b, H.handL, wound), dist(b, H.handR, wound))).toBeGreaterThan(before - 0.05);
    b.step(40);
    expect(Math.min(dist(b, H.handL, wound), dist(b, H.handR, wound))).toBeLessThan(0.2);
    // And lets go when its time is up.
    b.step(120);
    expect(Math.min(dist(b, H.handL, wound), dist(b, H.handR, wound))).toBeGreaterThan(before - 0.08);
  });

  it('stands lower and bent over when hurt, eased in, and goes back to its wound', () => {
    const b = body('trooper');
    const rest = { head: worldP(b, H.head), chest: axisOf(b, H.chest, new THREE.Vector3(0, 1, 0)) };
    const wound = worldP(b, H.chest).add(new THREE.Vector3(0.08, 0.1, 0.12));
    b.anim.holdWound(H.chest, wound, 0.3);
    b.anim.setHurt(1, 0);
    b.step(1);
    // Nothing on the first frame.
    expect(rest.head.y - worldP(b, H.head).y).toBeLessThan(0.01);
    b.step(150);
    expect(rest.head.y - worldP(b, H.head).y).toBeGreaterThan(0.06);
    expect(axisOf(b, H.chest, new THREE.Vector3(0, 1, 0)).z - rest.chest.z).toBeGreaterThan(0.15);
    // Over the next ten seconds a hand is on the wound for some of the time, and off it for some.
    const at = worldP(b, H.chest).add(new THREE.Vector3(0.08, 0.1, 0.12));
    let on = 0;
    for (let i = 0; i < 600; i++) {
      b.step(1);
      if (Math.min(dist(b, H.handL, at), dist(b, H.handR, at)) < 0.22) on++;
    }
    expect(on).toBeGreaterThan(60);
    expect(on).toBeLessThan(540);
    b.anim.setHurt(0, 0);
    b.step(200);
    expect(rest.head.y - worldP(b, H.head).y).toBeLessThan(0.015);
  });

  it('dips on a weak leg at each step, leaning over it', () => {
    const walk = (limp: number) => {
      const b = body('trooper');
      b.anim.setHurt(0, limp);
      let low = Infinity, lean = 0, high = -Infinity;
      for (let i = 0; i < 600; i++) {
        b.root.position.z += 1.6 * DT;
        b.anim.setLocomotion({ speed: 1.6, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
        b.anim.update(DT, 0);
        if (i < 240) continue;
        b.root.updateMatrixWorld(true);
        const hips = worldP(b, H.hips);
        high = Math.max(high, hips.y);
        if (hips.y < low) {
          low = hips.y;
          // Which way the trunk leans at the bottom of the dip: the chest against the hips, to the body's left (+X).
          lean = worldP(b, H.chest).x - hips.x;
        }
      }
      return { low, lean, high };
    };
    const even = walk(0), left = walk(1), right = walk(-1);
    // 4% of its height at the bottom of the weak leg's step, and the good leg's step as high as it was.
    expect(even.low - left.low).toBeGreaterThan(0.03);
    expect(even.low - right.low).toBeGreaterThan(0.03);
    expect(Math.abs(left.high - even.high)).toBeLessThan(0.01);
    expect(left.lean).toBeGreaterThan(0.005);
    expect(right.lean).toBeLessThan(-0.005);
  });
});

describe('a soldier in a fire team', () => {
  it('moves the support hand during a standard reload and returns it to the grip', async () => {
    const { Soldier } = await import('../../enemies/outpost/soldier');
    const { animateReload } = await import('../../enemies/outpost/behaviours');
    const s = new Soldier(), b = body('trooper');
    s.e = { char: { anim: b.anim } } as unknown as typeof s.e;
    b.anim.setGrip({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });
    b.step(30);
    const start = worldP(b, H.handL);
    animateReload(s);
    expect(b.anim.reloading).toBe(true);
    const travel = trace(b, Math.ceil(s.def.reload / DT), () => worldP(b, H.handL).distanceTo(start));
    expect(Math.max(...travel)).toBeGreaterThan(0.12);
    b.step(30);
    expect(b.anim.reloading).toBe(false);
    expect(worldP(b, H.handL).distanceTo(start)).toBeLessThan(0.08);
  });

  it('turns the head further than the chest, and releases both when the next actor has no cue', () => {
    const b = body('trooper');
    const head = worldQ(b, H.head), chest = worldQ(b, H.chest);
    const attention = { yaw: 0.8, pitch: 0.08, tilt: 0.04, brace: 0 };
    b.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true, attention });
    attention.yaw = 0; // The manager reuses its inputs before the physics step.
    b.anim.update(DT, 0);
    b.root.updateMatrixWorld(true);
    expect(worldQ(b, H.head).angleTo(head)).toBeGreaterThan(0.6);
    expect(worldQ(b, H.chest).angleTo(chest)).toBeGreaterThan(0.04);
    expect(worldQ(b, H.chest).angleTo(chest)).toBeLessThan(0.2);
    b.step(1);
    expect(worldQ(b, H.head).angleTo(head)).toBeLessThan(0.05);
    expect(worldQ(b, H.chest).angleTo(chest)).toBeLessThan(0.05);
  });
});

it('leads with the shoulder in the first frame, without kicking the hips harder', () => {
  const was = DevFlags.impactTiming;
  const random = vi.spyOn(Math, "random").mockReturnValue(0.4);
  function first(enabled: boolean) {
    DevFlags.impactTiming = enabled;
    const b = body('trooper');
    const look = () => axisOf(b, H.chest, new THREE.Vector3(0, 0, 1)).x;
    const rest = look(), hips = worldP(b, H.hips);
    b.anim.flinch(H.chest, FRONT, 1.05, shoulder(b, 1));
    b.step(1);
    return { turn: look() - rest, shift: hips.distanceTo(worldP(b, H.hips)) };
  }
  try {
    const off = first(false), on = first(true);
    expect(on.turn).toBeGreaterThan(off.turn * 1.15);
    expect(on.shift).toBeCloseTo(off.shift, 4);
  } finally {
    DevFlags.impactTiming = was;
    random.mockRestore();
  }
});

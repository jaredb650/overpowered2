import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gore4 } from '../../core/gore4';
import { archetypeById, rigFor } from '../archetypes';
import { HumanoidBone as H, type GoreRegion } from '../rig';
import { HumanoidAnimator } from './HumanoidAnimator';
import { postureShape } from './postures';
import { ImpactChain } from './propagation';

const dt = 1 / 60;
const dir = new THREE.Vector3(0, 0, -1);
const order = ['collar', 'ribs', 'down', 'elbow', 'wrist', 'prop'] as const;

function measure(region: GoreRegion, hz: number, size = 1) {
  const c = new ImpactChain();
  c.push(region, size, 1, 0, -1);
  const keys = [...order, 'knee', 'hips', 'up', 'chin', 'forearm', 'belly'] as const;
  const peaks = Object.fromEntries(keys.map(k => [k, { t: 0, value: 0 }]));
  for (let f = 1; f <= hz; f++) {
    c.step(1 / hz);
    for (const k of keys) if (c[k].pressure > peaks[k]!.value) peaks[k] = { t: f / hz, value: c[k].pressure };
  }
  expect(c.active).toBe(false);
  return peaks;
}

describe('linked response', () => {
  it('transmits from the point of contact at 30, 60 and 120 Hz', () => {
    const reference = measure('chest', 120);
    for (const hz of [30, 60, 120]) {
      const high = measure('chest', hz);
      let prev = 0;
      for (const k of order) {
        const { t, value } = high[k]!;
        expect(t, k).toBeGreaterThan(prev);
        expect(Math.abs(t - reference[k]!.t), k).toBeLessThan(0.026);
        expect(Math.abs(value - reference[k]!.value), k).toBeLessThan(0.06);
        prev = t;
      }
      const low = measure('shinR', hz);
      expect(low.knee!.t).toBeLessThan(low.hips!.t);
      expect(low.hips!.t).toBeLessThan(low.up!.t);
      expect(low.up!.t).toBeLessThan(low.elbow!.t);
      expect(low.collar!.value).toBe(0);
      expect(high.knee!.value).toBe(0);
    }
    const fore = measure('handL', 60);
    expect(fore.forearm!.t).toBeLessThan(fore.collar!.t);
    expect(fore.prop!.t).toBeGreaterThan(reference.prop!.t);
    expect(measure('head', 60).chin!.value).toBeGreaterThan(0.9);
    expect(measure('abdomen', 60).belly!.value).toBeGreaterThan(0.9);
    expect(measure('chest', 60, 0.33).prop!.value).toBeCloseTo(reference.prop!.value * 0.33, 2);
  });

  it('preserves both transmitted tails when a second contact reverses the first', () => {
    const a = new ImpactChain(), b = new ImpactChain(), pair = new ImpactChain();
    for (const c of [a, pair]) c.push('armL', 0.56, 1, 0, -1);
    for (let i = 0; i < 9; i++) { a.step(dt); pair.step(dt); }
    expect(pair.wrist.side).toBeGreaterThan(0.1);
    const before = order.map(k => pair[k].side);
    for (const c of [b, pair]) c.push('armR', 0.74, -1, 0, -1);
    expect(order.map(k => pair[k].side)).toEqual(before);
    let reversed = false;
    for (let i = 0; i < 34; i++) {
      a.step(dt); b.step(dt); pair.step(dt);
      for (const k of order) expect(pair[k].side).toBeCloseTo(a[k].side + b[k].side, 7);
      if (i === 0) {
        expect(pair.collar.side).toBeLessThan(0);
        expect(pair.wrist.side).toBeGreaterThan(0.1);
      }
      if (pair.prop.side < -0.1) reversed = true;
    }
    expect(reversed).toBe(true);
  });

  it('bounds a continuous volley, including simultaneous contacts and a long pause', () => {
    const c = new ImpactChain();
    for (let i = 0; i < 180; i++) {
      for (let p = 0; p < 32; p++) c.push(p & 1 ? 'armL' : 'forearmL', 2, 1, 0, -1);
      c.step(dt);
      for (const k of order) expect(c[k].pressure).toBeLessThanOrEqual(1.36);
    }
    c.step(1);
    expect(c.active).toBe(false);
    for (const k of order) expect(c[k].pressure).toBe(0);
  });
});

const defaultMode = Gore4.propagation;
beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.4); });
afterEach(() => { vi.restoreAllMocks(); Gore4.propagation = defaultMode; });

function actor(armed = false) {
  const def = archetypeById('trooper'), rig = rigFor(def);
  const root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.set(...b.offset);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const anim = new HumanoidAnimator(bones, rig, def, root, new Set<GoreRegion>(), () => false);
  if (armed) anim.setGrip({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });
  const step = (n = 1, lod = 0) => {
    for (let i = 0; i < n; i++) {
      anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
      anim.update(dt, lod);
    }
    root.updateMatrixWorld(true);
  };
  const p = (bone: number) => bones[bone]!.getWorldPosition(new THREE.Vector3());
  const strike = (bone: number, enabled = true) => {
    Gore4.propagation = enabled;
    anim.braceImpact(bone, dir, 0.78, p(bone), { kind: 'bullet', lateral: 0.125 });
  };
  step(45);
  return { root, anim, bones, p, step, strike };
}

describe('transmission on the rendered humanoid', () => {
  it('shows a local response now and a delayed wrist and prop response with both hands on the same grip', () => {
    const on = actor(true), off = actor(true);
    on.strike(H.upperArmL);
    off.strike(H.upperArmL, false);
    let early = 0, late = 0, gap = 0;
    for (let i = 1; i <= 48; i++) {
      on.step(); off.step();
      const angle = on.bones[H.handR]!.getWorldQuaternion(new THREE.Quaternion())
        .angleTo(off.bones[H.handR]!.getWorldQuaternion(new THREE.Quaternion()));
      if (i === 1) expect(on.p(H.foreArmL).distanceTo(off.p(H.foreArmL))).toBeGreaterThan(0.008);
      if (i <= 3) early = Math.max(early, angle);
      if (i >= 12) late = Math.max(late, angle);
      const support = on.bones[H.handL]!.localToWorld(new THREE.Vector3(0, -0.09, 0));
      const local = on.bones[H.handR]!.worldToLocal(support);
      gap = Math.max(gap, Math.hypot(local.x, local.y + 0.09));
    }
    expect(late).toBeGreaterThan(0.09);
    expect(late).toBeGreaterThan(early * 2);
    expect(gap).toBeLessThan(0.015);
    expect(on.root.position.length()).toBe(0);
  });

  it('replays a velocity probe made before and during the first two impacts without consuming either', () => {
    const a = actor(), b = actor();
    const probe = () => {
      const qs = a.bones.map(bone => bone.quaternion.clone());
      const hips = a.bones[H.hips]!.position.clone();
      a.anim.update(1 / 90, 0, true);
      a.bones.forEach((bone, i) => bone.quaternion.copy(qs[i]!));
      a.bones[H.hips]!.position.copy(hips);
      a.root.updateMatrixWorld(true);
    };
    probe();
    for (let i = 0; i < 39; i++) {
      if (i === 0 || i === 7) for (const body of [a, b]) body.strike(i === 0 ? H.shinL : H.upperArmR);
      probe();
      for (const body of [a, b]) body.step();
      for (const k of [H.head, H.handL, H.handR, H.shinR, H.footL]) expect(a.p(k).distanceTo(b.p(k))).toBeLessThan(1e-7);
    }
  });

  it('shows the first frame at reduced detail, then releases the wrists across a hidden interval', () => {
    for (const lod of [1, 2]) {
      const a = actor(), off = actor();
      for (const body of [a, off]) {
        body.step(1, 2);
        body.strike(H.upperArmL, body === a);
        body.step(1, lod);
      }
      expect(a.p(H.foreArmL).distanceTo(off.p(H.foreArmL))).toBeGreaterThan(0.008);
      a.step(12);
      expect(a.bones[H.handL]!.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.1);
      a.step(70, 3);
      a.step(1, 2);
      expect(a.bones[H.handL]!.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-5);
      a.strike(H.upperArmL);
      a.step(1, lod);
      expect(a.bones[H.handL]!.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.001);
    }
  });

  it('takes two moving flinches without resetting the stride or changing the root and clears on reuse', () => {
    const a = actor(), b = actor();
    let separation = 0;
    for (let i = 0; i < 60; i++) {
      for (const body of [a, b]) {
        body.root.position.z += 2.8 * dt;
        body.anim.setLocomotion({ speed: 2.8, moveX: 0, moveZ: 1, aimYaw: 0.12, aimPitch: 0, grounded: true });
        if (i === 20 || i === 27) {
          Gore4.propagation = body === a;
          const bone = i === 20 ? H.upperArmL : H.chest;
          const before = body.p(H.handL);
          body.anim.flinch(bone, dir, 0.85, body.p(bone));
          expect(body.p(H.handL).distanceTo(before)).toBe(0);
        }
        body.anim.update(dt, 0);
        body.root.updateMatrixWorld(true);
      }
      separation = Math.max(separation, a.p(H.handL).distanceTo(b.p(H.handL)));
      expect(a.root.position.distanceTo(b.root.position)).toBe(0);
      for (const foot of [H.footL, H.footR]) expect(a.p(foot).distanceTo(b.p(foot))).toBeLessThan(0.035);
    }
    expect(separation).toBeGreaterThan(0.055);
    a.strike(H.upperArmR);
    for (const body of [a, b]) { body.anim.reset(); body.step(); }
    expect(a.p(H.handL).distanceTo(b.p(H.handL))).toBeLessThan(1e-6);
  });

  it('leaves the authored pose, a reload and the support hand in control', () => {
    for (const mode of ['scripted', 'reload', 'action']) {
      const a = actor(true), b = actor(true);
      for (const body of [a, b]) {
        if (mode === 'scripted') body.anim.scriptPosture(postureShape('bound'));
        if (mode === 'action') body.anim.play('attackHeavy');
        if (mode === 'reload') {
          body.anim.setCarry({ reload: { kind: 'mag', at: [0, 0, 0] } });
          expect(body.anim.reload(1)).toBe(true);
        }
        body.strike(H.foreArmR, body === a);
      }
      for (let i = 0; i < 20; i++) {
        a.step(); b.step();
        for (const k of [H.head, H.handL, H.handR, H.footL]) expect(a.p(k).distanceTo(b.p(k)), mode).toBeLessThan(1e-7);
      }
    }
    const a = actor(), b = actor();
    for (const body of [a, b]) {
      body.anim.balancePlant = { side: 1, blend: 1, load: 0.5, lift: 0, grip: new THREE.Quaternion(), point: new THREE.Vector3(0.3, 1.2, 0.22) };
      body.strike(H.upperArmL, body === a);
    }
    for (let i = 0; i < 20; i++) {
      a.step(); b.step();
      expect(a.p(H.handL).distanceTo(b.p(H.handL))).toBeLessThan(0.001);
    }
  });
});

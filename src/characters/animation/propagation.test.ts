import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gore4 } from '../../core/gore4';
import { Gore6 } from '../../core/gore6';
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

describe('separate loads on the two sides', () => {
  it.each([30, 60, 120, 240])('keeps the struck wrist ahead of the far wrist at %i Hz', hz => {
    const chain = new ImpactChain();
    chain.push('armL', 1, 1, -0.96, -0.28);
    const near = chain.left!, far = chain.right!;
    const links = [near.collar, near.ribs, chain.down, near.wrist, far.wrist, far.palm];
    const peaks = links.map(() => ({ at: 0, value: 0 }));
    for (let n = 1; n <= hz; n++) {
      chain.step(1 / hz);
      links.forEach((link, k) => {
        if (peaks[k]!.value < link.pressure) peaks[k] = { at: n / hz, value: link.pressure };
      });
      expect(far.collar.pressure).toBe(0);
    }
    for (const [k, goal] of [0.025, 0.065, 0.105, 0.125, 0.19, 0.24].entries()) {
      expect(Math.abs(peaks[k]!.at - goal)).toBeLessThan(0.022);
    }
    expect(peaks[3]!.value).toBeGreaterThan(0.52);
    expect(peaks[4]!.value).toBeGreaterThan(0.19);
    expect(chain.active).toBe(false);
    for (const link of links) expect(link.pressure).toBe(0);
  });

  it('limits the shared response without stealing the opposite impulse or losing the turning couple', () => {
    for (const sign of [-1, 1]) {
      const chain = new ImpactChain(), legacy = new ImpactChain(false);
      for (const c of [chain, legacy]) {
        c.push('armL', 1.25, 1, 0, -sign);
        c.push('armR', 1.25, -1, 0, sign);
        c.step(2 * dt);
      }
      expect(chain.left!.collar.pressure).toBeGreaterThan(1.18);
      expect(chain.left!.collar.pressure).toBe(chain.right!.collar.pressure);
      expect(chain.collar.pressure).toBeLessThanOrEqual(1.35);
      chain.step(2 * dt); legacy.step(2 * dt);
      expect(chain.ribs.side).toBeCloseTo(0, 9);
      expect(chain.ribs.forward).toBeCloseTo(0, 9);
      expect(chain.ribTurn * sign).toBeGreaterThan(0.12);
      expect(legacy.ribTurn).toBe(0);
      for (let i = 0; i < 44; i++) {
        for (const link of order) expect(chain[link].pressure).toBe(legacy[link].pressure);
        chain.step(dt); legacy.step(dt);
      }
    }
  });

  it('preserves the first forearm and shoulder as the other hand is struck', () => {
    const a = new ImpactChain(), b = new ImpactChain();
    for (const c of [a, b]) {
      c.push('handR', 1.25, -1, 0.85, -0.5);
      c.step(3 * dt);
    }
    b.push('handL', 1.25, 1, -0.85, 0.5);
    expect(b.left!.forearm.pressure).toBe(0);
    for (let i = 0; i < 15; i++) {
      a.step(dt); b.step(dt);
      for (const k of ['forearm', 'collar', 'ribs'] as const) {
        expect(a.right![k]).toEqual(b.right![k]);
      }
      if (i === 2) {
        expect(b.left!.collar.forward).toBeGreaterThan(0.2);
        expect(b.right!.wrist.forward).toBeLessThan(-0.1);
      }
    }
  });

  it('distinguishes the compressed knee from weight passing across the stance', () => {
    const c = new ImpactChain();
    c.push('shinR', 1.2, -1, 1, 0);
    c.step(2 * dt);
    expect(c.kneeLoad(-1)).toBeGreaterThan(1.15);
    expect(c.kneeLoad(1)).toBe(0);
    expect(c.kneeTransfer).toBeGreaterThan(0.5);
    c.push('footL', 1.2, 1, -1, 0);
    c.step(2 * dt);
    expect(c.kneeLoad(1)).toBeGreaterThan(1.15);
    expect(c.kneeLoad(-1)).toBeGreaterThan(0.6);
    expect(c.kneeTransfer).toBeLessThan(0);
    c.clear();
    expect(c.kneeTransfer).toBe(0);
  });
});

const defaultMode = Gore4.propagation, bilateral = Gore6.bilateral;
beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.4); });
afterEach(() => { vi.restoreAllMocks(); Gore4.propagation = defaultMode; Gore6.bilateral = bilateral; });

function actor(armed = false, gone = new Set<GoreRegion>()) {
  const def = archetypeById('trooper'), rig = rigFor(def);
  const root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.set(...b.offset);
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const anim = new HumanoidAnimator(bones, rig, def, root, gone, bone => gone.has(rig.bones[bone]!.region));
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

  it('rocks a shared grip around the resisting hand through a stagger, then recovers without a new clock or draw', () => {
    const earlier = actor(true), moving = actor(true);
    const rng = vi.mocked(Math.random).mockClear();
    let gap = 0, front = 0, rear = 0;
    for (let i = 0; i < 70; i++) {
      for (const body of [earlier, moving]) {
        Gore6.bilateral = body === moving;
        if (i === 0 || i === 6) {
          if (i === 6) body.anim.play('stagger');
          body.strike(i === 0 ? H.upperArmL : H.upperArmR);
        }
        body.step();
      }
      const support = moving.bones[H.handL]!.localToWorld(new THREE.Vector3(0, -0.09, 0));
      const local = moving.bones[H.handR]!.worldToLocal(support);
      gap = Math.max(gap, Math.hypot(local.x, local.y + 0.09));
      const difference = (k: number) => earlier.p(k).distanceTo(moving.p(k));
      if (i < 6) front = Math.max(front, difference(H.handL));
      if (i > 6) rear = Math.max(rear, difference(H.handR));
      expect(moving.root.position).toEqual(earlier.root.position);
      if (i > 55) for (const k of [H.handL, H.handR, H.head, H.footR]) expect(difference(k)).toBeLessThan(1e-6);
    }
    expect(front).toBeGreaterThan(0.01);
    expect(rear).toBeGreaterThan(0.02);
    expect(gap).toBeLessThan(0.015);
    expect(rng).not.toHaveBeenCalled();
  });

  it('leaves the shared random stream alone on the moving flinch and stagger path', () => {
    // Isolate the animator from the impact sounds that a physical fall can trigger.
    const previous = actor(true), current = actor(true);
    const rng = vi.mocked(Math.random).mockClear();
    let offset = 0;
    for (let tick = 0; tick < 120; tick++) {
      for (const body of [previous, current]) {
        Gore6.bilateral = body === current;
        body.root.position.z += 1.45 * dt;
        body.anim.setLocomotion({ speed: 1.45, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
        if (tick === 20 || tick === 26) {
          const bone = tick === 20 ? H.upperArmL : H.upperArmR;
          if (tick === 26) body.anim.play('stagger');
          const direction = new THREE.Vector3(tick === 20 ? -0.85 : 0.85, 0, -1).normalize();
          body.anim.flinch(bone, direction, 1.25, body.p(bone));
        }
        body.anim.update(dt, 0);
        body.root.updateMatrixWorld(true);
      }
      if (tick >= 26) offset = Math.max(offset, current.p(H.handR).distanceTo(previous.p(H.handR)));
    }
    expect(offset).toBeGreaterThan(0.01);
    expect(rng).not.toHaveBeenCalled();
  });

  it('leaves a free arm’s swing intact when a scene interrupts an animated flinch', () => {
    const current = actor(), original = actor();
    for (const body of [current, original]) {
      Gore6.bilateral = body === current;
      body.anim.flinch(H.upperArmL, dir, 1.05, body.p(H.foreArmL));
      body.step(5);
    }
    expect(current.p(H.handL).distanceTo(original.p(H.handL))).toBeGreaterThan(0.03);
    for (const body of [current, original]) body.anim.scriptPosture(postureShape('bound'));
    for (let i = 0; i < 30; i++) {
      current.step(); original.step();
      for (const k of [H.handL, H.handR, H.head]) expect(current.p(k).distanceTo(original.p(k))).toBeLessThan(1e-6);
    }
  });

  it('gives a scene both hands after an interruption and ignores a missing limb', () => {
    const a = actor(true), b = actor(true);
    for (const body of [a, b]) {
      Gore6.bilateral = body === a;
      body.strike(H.foreArmR);
      body.step(5);
      body.strike(H.foreArmL);
      body.anim.scriptPosture(postureShape('bound'));
      body.step();
      body.strike(H.handR);
      body.step(8);
    }
    for (const k of [H.handL, H.handR, H.head, H.footR]) expect(a.p(k).distanceTo(b.p(k))).toBeLessThan(1e-6);
    const missing = new Set<GoreRegion>(['handL']);
    const c = actor(true, missing), rest = actor(true, missing);
    Gore6.bilateral = true;
    c.strike(H.handL);
    c.step(12); rest.step(12);
    expect(c.p(H.handR).distanceTo(rest.p(H.handR))).toBeLessThan(1e-6);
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
    for (const mode of ['scripted', 'reload', 'action', 'shield', 'blades', 'move']) {
      const a = actor(true), b = actor(true);
      for (const body of [a, b]) {
        if (mode === 'scripted') body.anim.scriptPosture(postureShape('bound'));
        if (mode === 'action') body.anim.play('attackHeavy');
        if (mode === 'shield') body.anim.setShield(new THREE.Quaternion());
        if (mode === 'blades') body.anim.setStance('blades');
        if (mode === 'move') {
          const key = { hips: [0, 0.89, 0], rot: [0, 0, 0], spine: [0, 0.1, 0],
            fl: { p: [0.12, 0.08, 0] }, fr: { p: [-0.12, 0.08, 0] } } as const;
          body.anim.playMove({ name: 'hold', fadeIn: 0.1, fadeOut: 0.1, keys: [{ ...key, t: 0 }, { ...key, t: 1 }] });
        }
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

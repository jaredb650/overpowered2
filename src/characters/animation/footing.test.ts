import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore6 } from '../../core/gore6';
import { measureAnimVelocity, SEED_STRIDE } from '../../gore/rag';
import { TestDummy } from '../../gore/testDummy';
import { archetypeById, rigFor } from '../archetypes';
import { HumanoidBone as H } from '../rig';
import { Footing } from './footing';
import { HumanoidAnimator } from './HumanoidAnimator';
import { postureShape } from './postures';
import { ImpactChain } from './propagation';

const dt = 1 / 60;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const dir = v(0, 0, -1);

describe('load under each foot', () => {
  it('holds a blow on the dangling leg for the next plant at 30, 60 and 120 Hz', () => {
    const peaks: number[] = [];
    for (const hz of [30, 60, 120]) {
      const f = new Footing(), chain = new ImpactChain();
      f.hit(0, 0, 0);
      chain.push('legL', 1, 1, 0, -1);
      let peak = 0;
      for (let i = 0; i < hz * 2; i++) {
        const planted = i >= hz / 3;
        chain.step(1 / hz);
        f.step(1 / hz, chain, planted, !planted, 1);
        if (!planted) expect(f.bendL).toBe(0);
        if (i === Math.ceil(hz / 3)) expect(chain.knee.pressure).toBeLessThan(0.01);
        peak = Math.max(peak, f.bendL);
      }
      expect(f.active).toBe(false);
      expect(f.drop).toBe(0);
      peaks.push(peak);
    }
    expect(Math.min(...peaks)).toBeGreaterThan(0.29);
    expect(Math.max(...peaks) - Math.min(...peaks)).toBeLessThan(0.045);
  });

  it('takes an upper hit through the ribs with a delay and preserves its direction', () => {
    const run = (across: number, hurt: number) => {
      const f = new Footing(), chain = new ImpactChain();
      f.hit(0, 0, hurt);
      chain.push('chest', 1.1, 0, across, -0.6);
      let early = 0, late = 0;
      for (let i = 0; i < 14; i++) {
        chain.step(dt);
        f.step(dt, chain, true, true, 1);
        if (i < 2) early = Math.max(early, f.drop);
        late = Math.max(late, f.drop);
      }
      return { early, late, shift: f.shift };
    };
    const a = run(0.8, 0.9), b = run(-0.8, 0.9), fresh = run(0.8, 0);
    expect(a.late).toBeGreaterThan(a.early * 5);
    expect(a.late).toBeGreaterThan(fresh.late * 1.4);
    expect(a.shift).toBeGreaterThan(0.002);
    expect(a.shift).toBeCloseTo(-b.shift, 6);
  });

  it('keeps a single angled step and lets both knees compress when struck together', () => {
    for (const pair of [false, true]) {
      const now = new Footing(), earlier = new Footing();
      const chain = new ImpactChain(), original = new ImpactChain(false);
      now.hit(0, 0, 0); earlier.hit(0, 0, 0);
      for (const response of [chain, original]) {
        response.push('legL', 1.1, 1, -0.6, -0.8);
        if (pair) response.push('legR', 1.1, -1, 0.6, -0.8);
      }
      let extra = 0;
      for (let i = 0; i < 48; i++) {
        chain.step(dt); original.step(dt);
        now.step(dt, chain, true, true, 1);
        earlier.step(dt, original, true, true, 1);
        if (pair) {
          expect(now.bendL).toBeCloseTo(now.bendR, 9);
          extra = Math.max(extra, now.drop - earlier.drop);
        } else {
          expect(now.bendL).toBeCloseTo(earlier.bendL, 9);
          expect(now.bendR).toBeCloseTo(earlier.bendR, 9);
          expect(now.shift).toBeCloseTo(earlier.shift, 9);
        }
      }
      if (pair) expect(extra).toBeGreaterThan(0.003);
    }
  });

  it('uses the physical weight split between two planted feet even with equally injured legs', () => {
    const a = new Footing(), b = new Footing();
    a.hit(0.75, 0.75, 0.3);
    b.hit(0.75, 0.75, 0.3);
    for (let i = 0; i < 32; i++) {
      a.weight(0.98); b.weight(0.02);
      a.step(dt, undefined, true, true, 1);
      b.step(dt, undefined, true, true, 1);
    }
    expect(a.shift).toBeLessThan(-0.02);
    expect(a.shift).toBeCloseTo(-b.shift, 6);
    expect(a.bendL).toBeCloseTo(b.bendR, 6);
    expect(a.drop).toBeGreaterThan(0.03);
    const old = a.shift;
    a.hit(0.75, 0.98, 0.75);
    expect(a.shift).toBe(old);
    for (let i = 0; i < 240; i++) {
      a.hit(1, 1, 1);
      a.step(dt, undefined, false, true, 1);
      expect(Math.abs(a.shift)).toBeLessThanOrEqual(0.062);
      expect(a.drop).toBeLessThanOrEqual(0.055);
    }
    expect(a.shift).toBeGreaterThan(0.025);
  });
});

const mode = { support: Gore6.support, propagation: Gore4.propagation, balancer: DevFlags.balancer };
beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.4); });
afterEach(() => {
  vi.restoreAllMocks();
  Gore6.support = mode.support;
  Gore4.propagation = mode.propagation;
  DevFlags.balancer = mode.balancer;
});

function walking(kind = 'trooper') {
  const def = archetypeById(kind), rig = rigFor(def), c = new TestDummy(rig);
  const { root, bones } = c;
  const anim = new HumanoidAnimator(bones, rig, def, root, c.severed, () => false);
  anim.setGrip({ socketPos: v(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: v(0, 0, 0.22) });
  const p = (i: number) => bones[i]!.getWorldPosition(new THREE.Vector3());
  const q = (i: number) => bones[i]!.getWorldQuaternion(new THREE.Quaternion());
  const events: { n: number; x: number; z: number }[] = [];
  let n = 0;
  anim.onFootstep = (x, _y, z) => events.push({ n, x, z });
  const step = (speed = 1.55, yaw = 0, lod = 0, grounded = true) => {
    n++;
    root.rotation.y = yaw;
    root.position.x += speed * dt * Math.sin(yaw);
    root.position.z += speed * dt * Math.cos(yaw);
    anim.setLocomotion({ speed, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded });
    anim.update(dt, lod);
    root.updateMatrixWorld(true);
  };
  const strike = (enabled = true, bone: number = H.thighL) => {
    anim.braceImpact(bone, dir, 0.95, p(bone), { kind: 'bullet' });
    return enabled && anim.loadLegs(0.55, 0, 0.35);
  };
  const probe = () => {
    const seeds = new Float32Array(bones.length * SEED_STRIDE);
    measureAnimVelocity(c, anim, v(0, 0, 1.55), seeds, true);
    return seeds;
  };
  for (let i = 0; i < 120; i++) {
    step();
    if (i > 45 && events.at(-1)?.n === n && events.at(-1)!.x > 0) break;
  }
  events.length = 0;
  return { anim, root, bones, step, p, q, events, strike, probe };
}

describe('the gait retains its clock and plants', () => {
  it.each(['trooper', 'gunner'])('buckles, catches the load and keeps the head and grip on a moving %s', kind => {
    const a = walking(kind), b = walking(kind);
    const rng = vi.mocked(Math.random).mockClear();
    expect(a.strike()).toBe(true);
    b.strike(false);
    let shift = 0, drop = 0, gap = 0, head = 0, slip = 0;
    let anchor: THREE.Vector3 | undefined, planted = 0;
    for (let i = 0; i < 135; i++) {
      if (i === 13) { a.strike(true, H.upperArmR); b.strike(false, H.upperArmR); }
      const speed = i < 48 ? 1.55 : 0;
      const yaw = Math.min(1, Math.max(0, i - 36) * 0.055);
      a.step(speed, yaw); b.step(speed, yaw);
      expect(a.root.position).toEqual(b.root.position);
      head = Math.max(head, a.q(H.head).angleTo(b.q(H.head)));
      shift = Math.max(shift, b.p(H.hips).x - a.p(H.hips).x);
      drop = Math.max(drop, b.p(H.hips).y - a.p(H.hips).y);
      const support = a.bones[H.handL]!.localToWorld(v(0, -0.09, 0));
      const local = a.bones[H.handR]!.worldToLocal(support);
      gap = Math.max(gap, Math.hypot(local.x, local.y + 0.09));
      if (a.events.length && planted++ < 4) {
        anchor ??= a.p(H.footR);
        slip = Math.max(slip, anchor.distanceTo(a.p(H.footR)));
      }
    }
    expect(shift).toBeGreaterThan(0.055);
    expect(drop).toBeGreaterThan(0.055);
    expect(head).toBeLessThan(0.1);
    expect(gap).toBeLessThan(0.015);
    expect(a.events.map(f => f.n)).toEqual(b.events.map(f => f.n));
    expect(b.events[0]!.x - a.events[0]!.x).toBeGreaterThan(0.07);
    expect(slip).toBeLessThan(0.03);
    expect(a.anim.adjustingFooting).toBe(false);
    expect(rng).not.toHaveBeenCalled();
  });

  it('rejects a wider landing when the floor drops away and still compresses the hips', () => {
    const a = walking(), b = walking();
    const ground = vi.fn((x: number) => x < -0.16 ? -1 : 0);
    a.anim.groundAt = b.anim.groundAt = ground;
    a.strike(); b.strike(false);
    let drop = 0;
    for (let i = 0; i < 36; i++) {
      a.step(); b.step();
      drop = Math.max(drop, b.p(H.hips).y - a.p(H.hips).y);
    }
    expect(ground.mock.calls.some(([x]) => x < -0.16)).toBe(true);
    expect(a.events.length).toBeGreaterThan(0);
    expect(a.events).toEqual(b.events);
    expect(drop).toBeGreaterThan(0.055);
  });

  it('samples the physical tread during an interrupted transfer and restores every probe', () => {
    const a = walking(), b = walking();
    const floor = (_x: number, _y: number, z: number) => z > 0 ? 0.12 : 0;
    a.anim.stepSupport = b.anim.stepSupport = floor;
    const heights: number[] = [];
    const onFoot = a.anim.onFootstep!;
    a.anim.onFootstep = (x, y, z, strength) => { heights.push(y); onFoot(x, y, z, strength); };
    for (let i = 0; i < 110; i++) {
      if (i === 0 || i === 16 || i === 41) { a.strike(); b.strike(); }
      const dir = i < 15 ? -0.06 : 0.08;
      a.anim.weightOnLeft(0.5, dir, 0.09);
      b.anim.weightOnLeft(0.5, dir, 0.09);
      a.probe();
      const yaw = Math.min(0.65, Math.max(0,i-14)*0.035);
      a.step(1.55, yaw);
      b.step(1.55, yaw);
      for (const bone of [H.footL, H.footR, H.hips, H.handL]) {
        expect(a.p(bone).distanceTo(b.p(bone))).toBeLessThan(1e-7);
      }
    }
    expect(a.events).toEqual(b.events);
    expect(heights[0]).toBeCloseTo(0.12, 5);
  });

  it('passes motion to the rag seed without consuming a swing or the next contact', () => {
    const a = walking(), b = walking(), off = walking();
    a.probe(); // compile a probe plan before the first blow
    let speed = 0;
    for (let i = 0; i < 80; i++) {
      if (i === 0 || i === 18) {
        const bone = i ? H.upperArmR : H.shinL;
        a.strike(true, bone); b.strike(true, bone); off.strike(false, bone);
      }
      const va = a.probe(), vo = off.probe();
      const k = H.hips * SEED_STRIDE;
      speed = Math.max(speed, Math.hypot(va[k]! - vo[k]!, va[k + 1]! - vo[k + 1]!));
      a.step(); b.step(); off.step();
      for (const bone of [H.hips, H.shinL, H.footL, H.footR, H.handR, H.head]) {
        expect(a.p(bone).distanceTo(b.p(bone))).toBeLessThan(1e-7);
      }
    }
    expect(speed).toBeGreaterThan(0.3);
    expect(a.events).toEqual(b.events);
  });

  it('respects the old switches, action ownership and pooled resets', () => {
    const a = walking();
    Gore6.support = false;
    expect(a.strike()).toBe(false);
    Gore6.support = true;
    Gore4.propagation = false;
    expect(a.strike()).toBe(false);
    Gore4.propagation = true;
    DevFlags.balancer = true;
    expect(a.strike()).toBe(false);
    DevFlags.balancer = false;
    for (const action of ['script', 'reload', 'attack', 'jump', 'hidden', 'reset', 'execution']) {
      const b = walking();
      expect(b.strike()).toBe(true);
      for (let i = 0; i < 12; i++) b.step();
      if (action === 'script') b.anim.scriptPosture(postureShape('bound'));
      if (action === 'reload') {
        b.anim.setCarry({ reload: { kind: 'mag', at: [0, 0, 0] } });
        expect(b.anim.reload(1)).toBe(true);
      }
      if (action === 'attack') b.anim.play('attackHeavy');
      if (action === 'reset') b.anim.reset();
      if (action === 'execution') b.anim.setToeRoll(false);
      b.step(1.55, 0, action === 'hidden' ? 3 : 0, action !== 'jump');
      if (action !== 'reset') expect(b.strike(), action).toBe(false);
      for (let i = 0; i < 18; i++) b.step();
      expect(b.anim.adjustingFooting, action).toBe(false);
    }
  });
});

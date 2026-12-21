import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FrameMelee } from './melee';

describe('Frame melee timing', () => {
  it.each([30, 60, 144])('latches each directional tap for one contact at %i Hz, then chains a hook', hz => {
    for (const [x, z, index] of [[-1, 0, 3], [1, 0, 4], [1, -1, 5]]) {
      const m = new FrameMelee();
      expect(m.step(0, true, true, false, x, z)).toBe('start');
      expect(m.index).toBe(index);
      expect(m.heavy).toBe(true);
      const hits: number[] = [];
      for (let i = 0; i < hz * 1.4; ++i) {
        if (m.step(1 / hz, false, i < hz * 0.95, false, -x, 0) === 'impact') hits.push(m.index);
      }
      expect(hits).toEqual([index, 0]);
      expect(m.step(0, true, false, true, x, z)).toBe('kick');
    }
  });

  it('queues the original direction even if the pilot changes footing before recovery', () => {
    const m = new FrameMelee();
    m.start(0);
    expect(m.step(0.14)).toBe('impact');
    m.step(0.17, true, false, false, -1);
    expect(m.step(0.16, false, false, false, 1)).toBe('start');
    expect(m.index).toBe(3);
    expect(m.label).toBe('SPINNING BACKFIST');
    m.reset();
    expect(m.step(0.9)).toBeNull();
  });

  it('winds up on opposite feet, sweeps through the sight, brakes on impact and recovers both mounts', () => {
    function pose(index: number, t: number, hit = false, inside = false, aimPitch = 0) {
      const m = new FrameMelee(), torso = new THREE.Group(), left = new THREE.Group(), right = new THREE.Group();
      torso.rotation.order = 'YXZ';
      left.rotation.x = right.rotation.x = aimPitch;
      torso.position.y = 3.9;
      left.position.set(-1.75, 4.05, -1.15);
      right.position.set(1.75, 4.05, -1.15);
      m.start(index);
      m.step(t);
      m.landed = hit;
      m.pose(torso, left, right, 0, inside);
      const arm = m.side < 0 ? left : right;
      const tip = new THREE.Vector3(0, 0, m.side < 0 ? -2.68 : -3.42).applyQuaternion(arm.quaternion).add(arm.position);
      return { left, right, tip, stance: m.stance };
    }
    for (const index of [3, 4]) {
      const side = index === 3 ? -1 : 1;
      expect(pose(index, 0.09).stance.right * side).toBeLessThan(-0.28);
      expect(pose(index, 0.22).stance.lift).toBeGreaterThan(0.45);
      expect(pose(index, 0.3).tip.x * side).toBeLessThan(-1);
      const contact = pose(index, 0.34);
      expect(contact.tip.z).toBeLessThan(-5.6);
      expect(Math.abs(contact.tip.x)).toBeLessThan(1.3);
      expect(contact.stance.right * side).toBeGreaterThan(0.38);
      expect(pose(index, 0.43).tip.x * side).toBeGreaterThan(pose(index, 0.43, true).tip.x * side + 1);
      expect(pose(index, 0.22, false, true).left.position.x).toBeLessThan(-1);
      expect(pose(index, 0.22, false, true).tip.x * side).toBeLessThan(0);
      expect(Math.abs(pose(index, 0.34, false, true).tip.x)).toBeLessThan(0.3);
      expect(pose(index, 0.45, false, true).tip.x * side).toBeGreaterThan(1.5);
    }
    expect(pose(5, 0.11).stance.height).toBeLessThan(-0.7);
    expect(pose(5, 0.23).tip.z).toBeLessThan(-5.6);
    expect(pose(5, 0.23).tip.y).toBeLessThan(2.6);
    expect(pose(5, 0.33).tip.y).toBeGreaterThan(pose(5, 0.33, true).tip.y + 2);
    for (const index of [3, 4, 5]) {
      for (let tick = 0; tick < 60; ++tick) {
        expect(pose(index, tick / 60).tip.y, `swing ${index}, tick ${tick}`).toBeGreaterThan(0);
        expect(pose(index, tick / 60, true, false, -0.77).tip.y, `downhill ${index}, tick ${tick}`).toBeGreaterThan(0);
      }
      const end = pose(index, index === 5 ? 0.759 : 0.869);
      for (const arm of [end.left, end.right]) {
        expect(arm.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.001);
        expect(arm.position.z).toBeCloseTo(-1.15, 3);
      }
    }
  });

  it.each([30, 60, 144])('produces one contact per swing at %i Hz', hz => {
    const melee = new FrameMelee();
    const hits: number[] = [];
    for (let frame = 0; frame < 3 * hz; frame++) {
      const event = melee.step(1 / hz, frame === 0, frame < hz * 1.2);
      if (event === 'impact') hits.push(melee.index);
    }
    expect(hits).toEqual([0, 1, 2]);
    expect(melee.active).toBe(false);
    expect(melee.step(0, true)).toBe('start');
    expect(melee.index).toBe(0);
  });

  it.each([30, 60, 144])('contacts once at full extension and recovers after a kick at %i Hz', hz => {
    const m = new FrameMelee();
    const events: string[] = [];
    for (let i = 0; i < hz; i++) {
      const event = m.step(1 / hz, i === 0, false, true);
      if (event) events.push(event);
      m.pose(new THREE.Group(), new THREE.Group(), new THREE.Group(), 0);
      if (event === 'kickImpact') {
        expect(i / hz).toBeGreaterThanOrEqual(0.16);
        expect(i / hz).toBeLessThan(0.16 + 1 / hz);
        expect(m.stance.boot).toBe(1);
        expect(m.stance.knee).toBe(0);
        m.landed = true;
      }
    }
    expect(events).toEqual(['kick', 'kickImpact']);
    expect(m.active).toBe(false);
    expect(m.stance.boot).toBe(0);
  });

  it('chambers, checks a connected heel, turns through a miss and lands facing forward', () => {
    const m = new FrameMelee();
    const sample = (time: number, landed = false) => {
      m.startKick();
      m.step(time);
      m.landed = landed;
      const torso = new THREE.Group();
      m.pose(torso, new THREE.Group(), new THREE.Group(), 0);
      return { ...m.stance, facing: torso.getWorldDirection(new THREE.Vector3()) };
    };
    expect(sample(0.065).height).toBeLessThan(-0.4);
    expect(sample(0.12).turn).toBeLessThan(0.8);
    expect(sample(0.16).lift).toBeGreaterThan(1);
    const hit = sample(0.24, true), miss = sample(0.24);
    expect(miss.turn).toBeGreaterThan(hit.turn + 0.5);
    expect(hit.advance).toBeLessThan(miss.advance);
    expect(sample(0.31).turn).toBeGreaterThan(Math.PI);
    expect(sample(0.49).height).toBeLessThan(-0.5);
    expect(sample(0.649).facing.z).toBeCloseTo(1);
    expect(sample(0.65).turn).toBe(0);
  });

  it('cannot accidentally turn a held attack into a boost kick or carry a queued attack across a reset', () => {
    const melee = new FrameMelee();
    expect(melee.step(0, false, true, true)).toBeNull();
    expect(melee.step(0, true, true, true)).toBe('kick');
    expect(melee.step(0.1, true, true, true)).toBeNull();
    expect(melee.step(0.06)).toBe('kickImpact');
    expect(melee.step(0.54, true)).toBe('start');
    expect(melee.step(0.15)).toBe('impact');
    melee.step(0.18, true);
    melee.reset();
    expect(melee.step(0.25)).toBeNull();
  });

  it('brakes on contact, carries a missed hook through and returns the arms to aim', () => {
    const melee = new FrameMelee();
    melee.start(0);
    melee.step(0.235);
    const pose = () => {
      const arm = new THREE.Group();
      melee.pose(new THREE.Group(), arm, new THREE.Group(), 0);
      return arm;
    };
    const miss = pose();
    melee.landed = true;
    const hit = pose();
    expect(Math.abs(miss.rotation.y)).toBeGreaterThan(Math.abs(hit.rotation.y));
    melee.step(0.25);
    expect(pose().position.length()).toBe(0);
    expect(pose().rotation.y).toBe(0);
  });
});

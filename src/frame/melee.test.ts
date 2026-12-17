import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FrameMelee } from './melee';

describe('Frame melee timing', () => {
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

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { ModelMaterials } from '../progression/modelkit';
import { StandIn } from './cockpit';
import { defaultLoadout, fitPart, frameStats } from './loadout';
import { FrameMelee } from './melee';
import { armStrike } from './arms/motion';
import { FrameMotion } from './motion';

const legs = ['legsStandard', 'legsSprinter', 'legsHeavy', 'legsSpider', 'legsAeroQuad', 'legsHound',
  'legsHover', 'legsWheels', 'legsTreads'] as const;
const engines = ['engineStandard', 'engineJet', 'engineRotor', 'engineOvercharge', 'engineAfterburner', 'engineBlink',
  'engineAssault', 'engineRedline', 'engineDiesel'] as const;

describe('Frame motion', () => {
  it('swings the heel or banked hull across the sight in midair for every leg and drive pairing', () => {
    const ctx = { render: { materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
    const body = new StandIn(new ModelMaterials(ctx), new THREE.Scene());
    const melee = new FrameMelee();
    const feet = new THREE.Vector3(), eye = new THREE.Vector3();
    const left = new THREE.Group(), right = new THREE.Group();
    for (const leg of legs) for (const drive of engines) {
      const kit = fitPart(fitPart(defaultLoadout(), leg), drive);
      const stats = frameStats(kit);
      expect(kit.legs).toBe(leg);
      expect(kit.engine).toBe(drive);
      body.setLoadout(kit);
      const aim = () => {
        body.pose(feet, 0.8, 0, 0, 0, 0, 0, false, eye, { dt: 1 / 60, deferGear: true, hoverHeight: stats.hoverHeight });
        body.place(body.places.leftArm, left.position);
        body.place(body.places.rightArm, right.position);
        left.quaternion.identity();
        right.quaternion.identity();
      };
      aim();
      const from = left.position.clone(), other = right.position.clone();
      melee.startKick();
      expect(melee.step(0.16)).toBe('kickImpact');
      melee.pose(body.torso, left, right, 0);
      body.finishGear(melee.stance);
      expect(body.torso.rotation.z).toBeGreaterThan(0.45);
      expect(left.position.distanceTo(from)).toBeGreaterThan(0.45);
      expect(right.position.distanceTo(other)).toBeGreaterThan(0.45);
      expect(body.legs.rotation.y).toBeCloseTo(0.91);
      expect(body.legs.position.y).toBeGreaterThan(1);
      const active = body.legs.children.find(c => c.visible)!;
      if (body.hasPads) {
        const boot = active.getObjectByName('skid.RF')!;
        const heel = boot.getWorldPosition(new THREE.Vector3());
        expect(heel.z, leg).toBeLessThan(-4.7);
        expect(heel.x, leg).toBeGreaterThan(1.5);
        expect(heel.y, leg).toBeGreaterThan(3);
        expect(boot.rotation.z).toBeGreaterThan(1);
        expect(active.getObjectByName('skid.LF')!.position.y).toBeGreaterThan(1);
      } else {
        expect(active.children.some(c => c.position.x > 0.7 && c.rotation.z > 0.3), leg).toBe(true);
      }
      body.legs.updateMatrixWorld(true);
      active.traverse(c => { if (!c.matrixWorld.elements.every(Number.isFinite)) throw Error(leg + '/' + drive); });
      aim();
      melee.landed = true;
      expect(melee.step(0.09)).toBeNull();
      melee.pose(body.torso, left, right, 0);
      body.finishGear(melee.stance);
      if (body.hasPads) {
        const heel = active.getObjectByName('skid.RF')!.getWorldPosition(new THREE.Vector3());
        expect(heel.x, leg).toBeLessThan(-0.8);
        expect(heel.y, leg).toBeGreaterThan(2.5);
      }
    }
  });

  it.each(['slash', 'return', 'split', 'impale', 'wave', 'jab', 'pile', 'bash'] as const)(
    'mirrors the %s waist, foot brace, free arm and thruster drive', move => {
      for (const side of ['left', 'right'] as const) {
        const m = new FrameMelee();
        const torso = new THREE.Group(), left = new THREE.Group(), right = new THREE.Group();
        armStrike({
          bore: v => v, muzzle: v => v, turn() {}, recoil() {},
          stance: (...args) => m.stance.weapon(side, ...args),
        }, side, move, 0.03, 0.36);
        m.pose(torso, left, right, 0);
        expect(Math.abs(torso.rotation.y)).toBeGreaterThan(0.17);
        expect(torso.position.z).toBeLessThan(-0.3);
        expect(Math.sign(m.stance.brace)).toBe(side === 'left' ? 1 : -1);
        expect(m.stance.thrust).toBeGreaterThan(0.5);
        expect(Math.abs((side === 'left' ? right : left).rotation.y)).toBeGreaterThan(0.14);
      }
    });

  it('tucks on ascent, opens on descent, compresses on touchdown and settles', () => {
    const m = new FrameMotion(), feet = new THREE.Vector3();
    const step = (airborne: boolean, vy: number) => m.sample(1 / 60, 0, 0, 0, 0, feet, feet,
      { airborne, velocity: new THREE.Vector3(0, vy, -7) });
    for (let i = 0; i < 20; i++) step(true, 12);
    expect(m.climb).toBeGreaterThan(0.9);
    for (let i = 0; i < 20; i++) step(true, -22);
    expect(m.fall).toBeGreaterThan(0.9);
    step(false, 0);
    expect(m.air).toBe(0);
    expect(m.landing).toBe(1);
    for (let i = 0; i < 40; i++) step(false, 0);
    expect(m.landing).toBeLessThan(0.01);
  });
});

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
  it('plants the support foot or rocks the hull on the contact frame for every leg and drive pairing', () => {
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
      body.pose(feet, 0.8, 0, 0, 0, 0, 0, false, eye, { dt: 1 / 60, deferGear: true, hoverHeight: stats.hoverHeight });
      body.place(body.places.leftArm, left.position);
      body.place(body.places.rightArm, right.position);
      const from = left.position.clone(), other = right.position.clone();
      melee.startKick();
      expect(melee.step(0.16)).toBe('kickImpact');
      melee.pose(body.torso, left, right, 0);
      body.finishGear(melee.stance);
      expect(body.torso.rotation.x).toBeGreaterThan(0.25);
      expect(left.position.distanceTo(from)).toBeGreaterThan(0.45);
      expect(right.position.distanceTo(other)).toBeGreaterThan(0.45);
      expect(body.legs.rotation.y).toBeCloseTo(0);
      const active = body.legs.children.find(c => c.visible)!;
      if (body.hasPads) {
        const boot = active.getObjectByName('skid.RF')!;
        expect(boot.position.z, leg).toBeLessThan(-3);
        expect(boot.rotation.x).toBeGreaterThan(1);
        expect(boot.position.y).toBeGreaterThan(1.5);
        expect(active.getObjectByName('skid.LF')!.position.y).toBeCloseTo(0.36);
      } else {
        expect(active.children.some(c => c.position.z < -0.8 && c.rotation.x > 0.1), leg).toBe(true);
      }
      body.legs.updateMatrixWorld(true);
      active.traverse(c => { if (!c.matrixWorld.elements.every(Number.isFinite)) throw Error(leg + '/' + drive); });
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

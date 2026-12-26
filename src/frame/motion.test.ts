import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { ModelMaterials } from '../progression/modelkit';
import { FRAME_PLACES, StandIn } from './cockpit';
import { defaultLoadout, fitPart, frameStats } from './loadout';
import { FrameMelee } from './melee';
import { armStrike } from './arms/motion';
import { FrameMotion } from './motion';
import { buildStruts } from './models/struts';
import { FRAME } from './data';

const legs = ['legsStandard', 'legsSprinter', 'legsHeavy', 'legsSpider', 'legsAeroQuad', 'legsHound',
  'legsHover', 'legsWheels', 'legsTreads'] as const;
const engines = ['engineStandard', 'engineJet', 'engineRotor', 'engineOvercharge', 'engineAfterburner', 'engineBlink',
  'engineAssault', 'engineRedline', 'engineDiesel'] as const;

function walker() {
  const ctx = { render: { materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
  const rig = buildStruts(new ModelMaterials(ctx), FRAME_PLACES.hips, undefined, 'walker');
  const left = rig.group.getObjectByName('skid.LF')!, right = rig.group.getObjectByName('skid.RF')!;
  const pose = (m: FrameMotion) => rig.pose(m.stride, m.walk, m.lift, 0, 0, 0, false, false, m);
  return { left, right, pose };
}

describe('Frame motion', () => {
  it('locks the support sole in world space while turning, then rolls the other toe up to plant', () => {
    const { left, right, pose } = walker();
    const m = new FrameMotion(), feet = new THREE.Vector3(), last = feet.clone();
    const axis = new THREE.Vector3(0, 1, 0);
    const sample = (stride: number) => {
      last.copy(feet);
      feet.z = -stride * FRAME.stride.full;
      m.sample(1 / 60, stride, 1, stride, 0, feet, last, { velocity: new THREE.Vector3(0, 0, -7) });
      pose(m);
      return left.position.clone().applyAxisAngle(axis, stride).add(feet);
    };
    const plant = sample(0);
    const yaw = left.rotation.y;
    const compression = m.lift;
    for (let i = 1; i < 20; i++) {
      expect(sample(i / 40).distanceTo(plant)).toBeLessThan(1e-5);
      expect(left.rotation.y + i / 40).toBeCloseTo(yaw);
      expect(left.rotation.x).toBeCloseTo(0);
      if (i === 6) expect(right.rotation.x).toBeLessThan(-0.15);
      if (i === 10) {
        expect(right.position.y).toBeGreaterThan(1);
        expect(m.lift).toBeGreaterThan(compression + 0.08);
      }
      if (i === 15) expect(right.rotation.x).toBeGreaterThan(0.06);
    }
    sample(0.5);
    expect(right.position.y).toBeCloseTo(0.36);
    expect(right.rotation.x).toBeCloseTo(0);
    expect(m.lift).toBeCloseTo(compression, 1);
  });

  it('keeps the heavy and quad support pads within reach across a full-speed strafe', () => {
    const ctx = { render: { materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
    const body = new StandIn(new ModelMaterials(ctx), new THREE.Scene());
    const feet = new THREE.Vector3(), eye = new THREE.Vector3();
    for (const leg of ['legsHeavy', 'legsSpider', 'legsAeroQuad'] as const) {
      body.setLoadout(fitPart(defaultLoadout(), leg));
      const velocity = new THREE.Vector3(1, 0, leg === 'legsHeavy' ? 0 : -1).setLength(FRAME.walk.forward);
      body.pose(feet, 0, 0, 0, 0, 0, 0, false, eye, { parked: true });
      body.awake = Infinity;
      const active = body.legs.children.find(c => c.visible)!;
      for (const pair of [0, 1]) {
        const pads = (pair ? ['RF', 'LB'] : ['LF', 'RB']).map(id => active.getObjectByName('skid.' + id)).filter(Boolean);
        expect(pads.length).toBe(leg === 'legsHeavy' ? 1 : 2);
        const anchors: THREE.Vector3[] = [];
        const dt = FRAME.stride.full / (42 * FRAME.walk.forward);
        for (let i = 0; i < 21; i++) {
          feet.addScaledVector(velocity, dt);
          body.pose(feet, 0, 0, pair / 2 + i / 42, 1, 0, 0, false, eye, { dt, velocity });
          pads.forEach((pad, index) => {
            const sole = pad!.getWorldPosition(new THREE.Vector3());
            if (i === 0) anchors.push(sole);
            expect(sole.distanceTo(anchors[index]), leg).toBeLessThan(1e-5);
          });
        }
      }
    }
  });

  it.each([-1, 1])('banks and slides toward %i then braces against the stop without pitching forward', side => {
    const { left, right, pose } = walker();
    const m = new FrameMotion(), feet = new THREE.Vector3(), velocity = new THREE.Vector3();
    const sample = (charging: boolean) => {
      velocity.x = charging ? 18 * side : 0;
      m.sample(1 / 60, 0, charging ? 1 : 0, 0, 0, feet, feet, { charging, velocity });
      pose(m);
    };
    sample(false);
    for (let i = 0; i < 25; i++) sample(true);
    expect(m.bank * side).toBeLessThan(-0.5);
    expect(m.lift).toBeLessThan(-0.34);
    const [lead, trail] = side < 0 ? [left, right] : [right, left];
    expect(lead.position.y).toBeCloseTo(0.36);
    expect(trail.position.y).toBeGreaterThan(0.55);
    expect(trail.position.y).toBeLessThan(0.7);
    expect(right.position.x - left.position.x).toBeGreaterThan(3.6);
    for (let i = 0; i < 8; i++) {
      sample(false);
      expect(m.pitch).toBeCloseTo(0);
    }
    expect(m.bank * side).toBeGreaterThan(0.1);
  });

  it('reverses the lead skid in a backward boost and resolves pilot direction relative to the legs', () => {
    const { left, right, pose } = walker();
    const feet = new THREE.Vector3();
    for (const z of [-1, 1]) {
      const m = new FrameMotion();
      m.sample(1 / 60, 0.2, 1, 0, 0, feet, feet, { charging: true, dashDirX: 0, dashDirZ: z });
      pose(m);
      expect(m.pitch * z).toBeGreaterThan(0.5);
      expect((right.position.z - left.position.z) * z).toBeGreaterThan(2);
      expect(right.position.y).toBeCloseTo(0.36);
    }
    const m = new FrameMotion();
    m.sample(1 / 60, 0, 1, 0, Math.PI / 2, feet, feet, { charging: true, dashDirX: 1, dashDirZ: 0 });
    expect(m.moveX).toBeCloseTo(0);
    expect(m.moveZ).toBeCloseTo(-1);
    expect(m.bank).toBeLessThan(-0.5);
  });

  it('drops both skids for the stomp, rebounds after contact and clears inertia on a replica snap', () => {
    const { left, right, pose } = walker();
    const m = new FrameMotion(), feet = new THREE.Vector3();
    const sample = (vy: number) => {
      m.sample(1 / 60, 0.25, 0, 0, 0, feet, feet, {
        airborne: !!vy, stomping: vy < 0, velocity: new THREE.Vector3(0, vy, 0),
      });
      pose(m);
    };
    sample(0);
    for (let i = 0; i < 15; i++) sample(14);
    expect(right.position.y - left.position.y).toBeGreaterThan(0.8);
    for (let i = 0; i < 15; i++) sample(-32);
    expect(right.position.x - left.position.x).toBeGreaterThan(3.4);
    sample(0);
    expect(m.lift).toBeLessThan(-0.26);
    for (const pad of [left, right]) expect(pad.position.y).toBeCloseTo(0.36);
    for (let i = 0; i < 11; i++) sample(0);
    expect(m.lift).toBeGreaterThan(0);
    sample(-32);
    m.sample(1 / 60, 0, 0, 2, 2, new THREE.Vector3(10, 0, 10), feet);
    expect([m.landing, m.stepX, m.stepZ, m.turnRate, m.bank, m.pitch, m.lift]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    m.sample(0, 0, 1, 0, 0, feet, feet, { parked: true, charging: true, jetMode: true, stomping: true });
    expect([m.walk, m.air, m.rush, m.flight, m.dive, m.lift]).toEqual([0, 0, 0, 0, 0, 0]);
  });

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

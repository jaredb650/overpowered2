import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GearResidue } from './gearResidue';
import { GearResponse } from './gearResponse';
import { Arm, FORE_LEN } from './arms';
import { Rig } from './rig';
import { Kind } from './kit/mesher';
import { VmBloodTuning } from './blood';

const V = THREE.Vector3;
const incoming = new V(0, 0.3, -1).normalize();
const dt = 1 / 60;

function fixture() {
  const g = new GearResidue({ patch: m => m });
  const root = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  const attr = (key: string, ...v: number[]) => geo.setAttribute(key, new THREE.Float32BufferAttribute(v, v.length));
  attr('position', 0, 0, 0);
  attr('normal', 0, 1, 0);
  attr('aBlood', 0.6, 1);
  attr('aAlb', 0.1, 0.1, 0.1, 0.58);
  attr('aKind', 0);
  attr('aSurf', 0.4, 0, 0, 0);
  attr('skinIndex', 3, 0, 0, 0);
  attr('skinWeight', 1, 0, 0, 0);
  const surface = new THREE.Mesh(geo);
  root.add(surface);
  root.position.set(0.13, -0.12, -0.5);
  root.updateMatrixWorld();
  const at = (t: number, y = -0.12, visible = true) => {
    root.position.y = y;
    root.updateMatrixWorld();
    g.update(t, dt, root, visible);
  };
  const position = () => {
    const m = new THREE.Matrix4();
    g.mesh.getMatrixAt(g.mesh.count - 1, m);
    return new V().setFromMatrixPosition(m);
  };
  return { g, root, surface, attr, at, position };
}

describe('deposits on first-person gear', () => {
  it('waits for the return, clings at rest, stretches, then falls independently and spends the drop only once', () => {
    const { g, root, at, position } = fixture();
    g.deposit(root, incoming, 1, 0.06);
    at(0.04);
    expect(g.mesh.count).toBe(0);
    for (let n = 8; n < 40; n++) at(n * dt);
    expect(g.mesh.count).toBe(1);
    expect(position().x).toBeCloseTo(0.13, 4);
    at(40 * dt, -0.135);
    expect(g.mesh.count).toBe(2);
    at(41 * dt, -0.14);
    expect(position().y).toBeGreaterThan(-0.135);
    at(45 * dt, -0.2);
    expect(g.mesh.count).toBe(1);
    const up = position().y;
    at(55 * dt, -0.1);
    expect(position().y).toBeLessThan(up);
    for (let n = 60; n < 140; n++) at(n * dt, -0.1 + Math.sin(n) * 0.04);
    expect(g.mesh.visible).toBe(false);
    expect(g.mesh.count).toBe(0);
  });

  it('tracks the rigid glove even across a weapon swap and keeps a pocket on its own model', () => {
    const { g, root, surface, at, position } = fixture();
    const hand = new THREE.Bone();
    surface.add(hand);
    hand.position.x = -0.05;
    root.updateMatrixWorld();
    g.deposit(surface, incoming, 1, 0, hand);
    g.deposit(root, incoming, 1, 0);
    at(0.15);
    expect(g.mesh.count).toBe(2);
    const other = new THREE.Group();
    hand.position.x = -0.09; // Pose discontinuity on equip.
    g.update(0.16, dt, other, true);
    expect(g.mesh.count).toBe(1);
    expect(position().x).toBeCloseTo(0.04);
    g.clear(root);
    at(0.18);
    at(0.65);
    expect(g.mesh.count).toBe(1);
    g.clear();
    expect(g.mesh.visible).toBe(false);
  });

  it('ignores a flat, an occluded cavity, a sight, cloth, a hot part and a tiny contact', () => {
    const { g, root, at, attr } = fixture();
    g.deposit(root, incoming, 0.01, 0);
    for (const ao of [1, 0.03]) {
      attr('aAlb', 0, 0, 0, ao);
      g.deposit(root, incoming, 1, 0);
    }
    attr('aAlb', 0, 0, 0, 0.62);
    attr('aBlood', 0.8, 0);
    g.deposit(root, incoming, 1, 0);
    attr('aBlood', 0.8, 1);
    attr('aKind', Kind.fabric);
    g.deposit(root, incoming, 1, 0);
    attr('aKind', Kind.plain);
    attr('aSurf', 0, 0, 0, 1);
    g.deposit(root, incoming, 1, 0);
    at(0.3);
    expect(g.mesh.count).toBe(0);
  });

  it('keeps steady travel, a hidden or teleported pose and a dry layer from releasing', () => {
    const { g, root, at } = fixture();
    g.deposit(root, incoming, 1, 0);
    for (let n = 0; n < 40; n++) at(n * dt, -0.12 + 0.002 * n);
    expect(g.mesh.count).toBe(1);
    at(0.8, -0.27, false);
    expect(g.mesh.count).toBe(0);
    at(0.85, -0.1);
    at(0.87, -0.32);
    expect(g.mesh.count).toBe(1);
    at(1.5, -0.32);
    expect(g.mesh.count).toBe(1);
    at(VmBloodTuning.dryTo + 1, -0.29);
    expect(g.mesh.count).toBe(0);
  });

  it('rinses once, even while submerged, and does not wash a later load away', () => {
    const { g, root, at } = fixture();
    g.deposit(root, incoming, 1, 0);
    at(0.2);
    g.clear(undefined, 0.2);
    at(0.22, -0.15);
    expect(g.mesh.count).toBe(1);
    g.clear(undefined, 0.9);
    at(1.4);
    expect(g.mesh.count).toBe(0);
    g.deposit(root, incoming, 1, 1.45);
    at(1.6);
    expect(g.mesh.count).toBe(1);
  });

  it('bounds repeated deposits without touching the gameplay RNG', () => {
    const { g, root, at } = fixture();
    const all = Array.from({ length: 80 }, () => root.clone());
    const random = vi.spyOn(Math, 'random');
    try {
      const late = new GearResidue({ patch: m => m });
      expect(Math.random).toBe(random);
      expect(late.mesh.uuid).not.toEqual(g.mesh.uuid);
      for (const o of all) g.deposit(o, incoming, 1, 0);
      at(0.2);
      expect(g['slots'].filter(s => s.frame)).toHaveLength(20);
      expect(g.mesh.instanceMatrix.count).toBe(40);
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
  });
});

describe('contact load through the forearms', () => {
  it('starts with the contact, checks the lead arm first, then rebounds and settles', () => {
    const r = new GearResponse();
    expect(r.bend(0.1, 1, 1)).toBeUndefined();
    r.strike(1, 'flesh');
    const x = (ms: number, side: 1 | -1 = 1) => r.bend(1 + ms / 1000, side, 1)?.x ?? 0;
    expect(x(0)).toBe(0);
    expect(x(17)).toBeGreaterThan(0);
    expect(x(17)).toBeGreaterThan(Math.abs(x(17, -1)));
    expect(x(33)).toBeGreaterThan(x(17));
    expect(x(67)).toBeLessThan(x(33));
    expect(x(100)).toBeLessThan(0);
    expect(x(230)).toBe(0);
    r.strike(1, 'hard');
    expect(x(22)).toBeGreaterThan(0.14);
    expect(r.bend(1.022, 1, 0)).toBeUndefined();
    r.reset();
    expect(x(22)).toBe(0);
  });

  it('waits for the spray to return and bounds independent overlapping contacts', () => {
    const r = new GearResponse();
    r.spray(0, incoming, 0.48, 0.08);
    expect(r.bend(0.033, -1, 1)).toBeUndefined();
    const load = r.bend(0.066, -1, 1)!.clone();
    expect(load.x).toBeLessThan(0);
    r.strike(0.05, 'hard');
    expect(r.bend(0.066, -1, 1)!.x).toBeCloseTo(load.x);
    expect(r.bend(0.09, -1, 1)!.length()).toBeLessThanOrEqual(0.18401);
  });

  it('moves the elbow, keeping both the authored wrist frame and the rigid forearm length', () => {
    const bones = Array.from({ length: 4 }, () => new THREE.Bone());
    const arm = Object.assign(Object.create(Arm.prototype), { bones });
    const wrist = new V(0.07, -0.15, -0.55);
    const q = new THREE.Quaternion();
    const shoulder = new V(-0.44, -0.62, -0.02), pole = new V(-0.55, -0.85, 0.1);
    const r = new GearResponse();
    r.spray(0, incoming, 0.44, 0.08);
    arm.solve(wrist, q, shoulder, pole, 1);
    const before = bones[1]!.position.clone();
    arm.solve(wrist, q, shoulder, pole, 1, null, false, r.bend(0.077, -1, 1));
    expect(bones[1]!.position.distanceTo(before)).toBeGreaterThan(0.01);
    expect(bones[1]!.position.distanceTo(wrist)).toBeCloseTo(FORE_LEN, 7);
    expect(bones[3]!.position.equals(wrist)).toBe(true);
    expect(bones[3]!.quaternion.equals(q)).toBe(true);
  });

  it('leaves scripted hands alone and never changes the existing swing or drag clock', () => {
    const run = (owns: boolean) => {
      const r = new Rig();
      Object.assign(r, { execHands: { owns }, def: { drag: { flesh: [0.42, 60] } } });
      r.swing('light1', 0.4, 0.3);
      r.contact('flesh');
      r['stepTimers'](1 / 60);
      return r;
    };
    const play = run(false), scene = run(true);
    expect(play.a.contact).toEqual(scene.a.contact);
    expect(play.a.swingP).toEqual(scene.a.swingP);
    expect(play['response']?.bend(0.035, 1, 1)).toBeDefined();
    expect(scene['response']?.bend(0.035, 1, 1)).toBeUndefined();
  });
});

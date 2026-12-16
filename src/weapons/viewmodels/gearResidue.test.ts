import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { GearResidue } from './gearResidue';
import { bakeSkids, findSkid, SKID_FACES } from './gearSkid';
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

function plate() {
  const f = fixture();
  const geo = f.surface.geometry;
  const attr = (name: string, size: number, values: number[]) =>
    geo.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  // One exposed face. No recess eligible for an ordinary bead.
  attr('position', 3, [-0.05, 0, -0.05, 0, 0, 0.1, 0.05, 0, -0.05]);
  for (const key of ['normal', 'aBlood', 'aSurf', 'aKind', 'skinIndex', 'skinWeight']) {
    const v = geo.getAttribute(key);
    const a = Array.from(v.array);
    attr(key, v.itemSize, [...a, ...a, ...a]);
  }
  attr('aAlb', 4, Array(12).fill(1));
  geo.setIndex([0, 1, 2]);
  bakeSkids(geo, false);
  const cast = () => f.g.deposit(f.root, incoming, 0.75, 0.065, undefined, 0);
  const mark = () => {
    const m = new THREE.Matrix4();
    f.g.mesh.getMatrixAt(0, m);
    return new V().setFromMatrixPosition(m);
  };
  return { ...f, geo, cast, mark };
}

describe('close returns on gear', () => {
  it('only adds flight for local close returns, leaving the original coat, clock and random draws intact', () => {
    const run = (distance = 1.2, close = true, owns = false, remote = false, spread = 0.08) => {
      const { root } = plate(), rig = new Rig();
      const arm = { bones: [null, null, null, new THREE.Bone()], mesh: new THREE.Mesh() };
      arm.mesh.visible = false;
      const camera = new THREE.PerspectiveCamera();
      Object.assign(rig, {
        def: { id: 'smg', model: { root } }, execHands: { owns }, armR: arm, armL: arm,
        ctx: {
          player: { eye: new V() }, coop: { world: { notMine: () => remote } },
          render: { camera, viewCamera: camera, materials: { patch: (m: unknown) => m } },
        },
      });
      const random = vi.fn(() => 0.32);
      rig.spatter(new V(0, 0, -distance), 0.55, false, random, spread, close);
      return {
        caught: rig['gear']?.['slots'].some(s => s.frame && Number.isFinite(s.cast)) ?? false,
        coat: rig.weaponBlood('smg'), time: rig['bloodClock'], random: random.mock.calls.length,
      };
    };
    const before = Gore5.firstPerson, spray = DevFlags.returnSpray;
    try {
      Gore5.firstPerson = true;
      const enabled = run();
      expect(enabled.caught).toBe(true);
      expect(run(1.2, true, false, false, 0).caught).toBe(true); // Instant coat from a close kill.
      expect(run(3.1).caught).toBe(false);
      expect(run(1.2, false).caught).toBe(false);
      expect(run(1.2, true, true).caught).toBe(false);
      expect(run(1.2, true, false, true).caught).toBe(false);
      DevFlags.returnSpray = false;
      expect(run().caught).toBe(false);
      DevFlags.returnSpray = spray;
      Gore5.firstPerson = false;
      expect(run()).toEqual({ ...enabled, caught: false });
    } finally { Gore5.firstPerson = before; DevFlags.returnSpray = spray; }
  });

  it('keeps both ends on one face and follows the incoming tangent, even in a rotated frame', () => {
    const { geo, root } = plate();
    root.rotation.y = 0.62;
    root.updateMatrixWorld();
    const hit = findSkid(geo, root.matrixWorld, incoming, 0.8, 0.5)!;
    const t = new THREE.Triangle(new V(-0.05, 0, -0.05), new V(0, 0, 0.1), new V(0.05, 0, -0.05));
    expect(t.containsPoint(hit.start)).toBe(true);
    expect(t.containsPoint(hit.start.clone().add(hit.delta))).toBe(true);
    expect(hit.delta.dot(hit.normal)).toBeCloseTo(0, 8);
    expect(hit.delta.clone().transformDirection(root.matrixWorld).z).toBeCloseTo(1, 7);
    expect(findSkid(geo, root.matrixWorld, new V(0, -1, 0), 1, 0)).toBeUndefined();
  });

  it('rejects the entire face if even one corner is excluded or deforms away from the glove', () => {
    for (const [attr, comp, value] of [
      ['skinIndex', 0, 5], ['skinWeight', 0, 0.2], ['aKind', 0, Kind.fabric], ['aSurf', 3, 1],
      ['aBlood', 0, 0], ['aBlood', 1, 0.95],
    ] as const) {
      const { geo, root } = plate();
      geo.getAttribute(attr).setComponent(2, comp, value);
      bakeSkids(geo, true);
      expect(findSkid(geo, root.matrixWorld, incoming, 1, 0), attr).toBeUndefined();
    }
  });

  it('approaches, compresses and slows to a stop, then shakes free once and leaves a posed mark behind', () => {
    const { g, root, cast, position, at, mark } = plate();
    cast();
    const piece = g['slots'][0]!;
    const t = piece.born;
    at(t * 0.25);
    const away = position();
    expect(away.y).toBeGreaterThan(-0.08);
    expect(g.mesh.count).toBe(1);
    at(t);
    expect(position().z).toBeGreaterThan(away.z);
    const contact = position();
    at(t + 0.035);
    const drag = position();
    at(t + 0.07);
    expect(drag.z - contact.z).toBeGreaterThan(position().z - drag.z);
    expect(drag.y).toBeGreaterThan(contact.y);
    at(t + 0.2);
    expect(g.mesh.count).toBe(2);
    expect(position().z - contact.z).toBeCloseTo(piece.skid.length(), 6);
    expect(piece.release).toBe(Infinity);
    const stain = mark();
    at(t + 0.22, -0.14);
    expect(piece.release).toBe(t + 0.22);
    at(t + 0.26, -0.18);
    expect(position().y).toBeGreaterThan(mark().y);
    expect(mark().y).toBeCloseTo(stain.y - 0.06, 6);
    at(t + 0.6, -0.13);
    expect(g.mesh.count).toBe(1);
    expect(mark().y).toBeCloseTo(stain.y - 0.01, 6);
    at(t + 0.64, -0.18);
    expect(g.mesh.count).toBe(1);
    g.clear(root);
    at(t + 0.7);
    expect(g.mesh.visible).toBe(false);
  });

  it('skips missed frames without replaying the approach or ejecting stationary material', () => {
    const run = (hz: number) => {
      const { g, root, cast, position } = plate();
      cast();
      for (let i = 1; i <= hz; i++) g.update(i / hz, 1 / hz, root, true);
      expect(g.mesh.count).toBe(2);
      expect(g['slots'][0]!.release).toBe(Infinity);
      return position();
    };
    expect(run(7)).toEqual(run(120));
  });

  it('cancels interrupted returns and rinses a released streak without reviving the flight', () => {
    const { g, at, cast } = plate();
    cast();
    at(0.04, -0.12, false);
    at(0.12);
    expect(g.mesh.count).toBe(0);
    cast();
    at(0.18);
    at(0.23, -0.14);
    expect(g.mesh.count).toBe(2);
    g.clear(undefined, 0.23);
    at(0.25);
    expect(g.mesh.count).toBe(1);
    at(0.24 + VmBloodTuning.rinse);
    expect(g.mesh.count).toBe(0);
  });

  it('stays within the draw, sampling and random budgets under repeated casts', () => {
    const { g, surface, root, at, geo } = plate();
    const all = Array.from({ length: 24 }, () => {
      const glove = surface.clone(), hand = new THREE.Bone();
      glove.position.copy(root.position);
      glove.add(hand);
      glove.updateMatrixWorld();
      return { glove, hand };
    });
    geo.setIndex(Array.from({ length: 3999 }, (_, i) => i % 3));
    bakeSkids(geo, true);
    const rng = vi.spyOn(Math, 'random'), reads = vi.spyOn(geo.index!, 'getX');
    try {
      for (const { glove, hand } of all) g.deposit(glove, incoming, 1, 0, hand, 0);
      expect(reads).toHaveBeenCalledTimes(SKID_FACES * 3 * all.length);
      at(0.25);
      expect(g['slots'].filter(s => Number.isFinite(s.cast))).toHaveLength(20);
      expect(g.mesh.count).toBe(40);
      expect(g.mesh.count).toBe(g.mesh.instanceMatrix.count);
      expect(rng).not.toHaveBeenCalled();
    } finally { reads.mockRestore(); rng.mockRestore(); }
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

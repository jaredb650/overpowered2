/**
 * The banana peel (`sliceOpts.hinge` and `reveal`, gore/peel.ts, sliced.ts `cutPeel`) on real Rapier with the test dummy:
 * three pieces, two joints that hold at the hinge and go with the pieces, the tops folding out, the caps, the reveal's
 * spills, and the energy blade's peel without one drop of blood.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { cutMesh } from './cut';
import { createGoreSystem, type Gore } from './index';
import { flareCut, mergeSides, PeelTuning, peelSideOf, ribCrossings } from './peel';
import { SliceTuning, type Half, type PeelHinge } from './sliced';
import { PeelBuild } from './peelBuild';
import { TestDummy } from './testDummy';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rig = humanoidRig('peel');

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const bloodCalls: string[] = [];

/**
 * A man whose baked body is a closed capsule on each bone's hit capsule, where the bone is: the test dummy's own bake
 * stands him twice his height. Each capsule is an island of its own, as a real body's gear is.
 */
class Capsules extends TestDummy {
  override bakePose(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    const defs = this.rig.bones;
    for (let i = 0; i < defs.length; i++) {
      const hit = defs[i]!.hit;
      if (!hit || this.severed.has(defs[i]!.region)) continue;
      const m = this.bones[i]!.matrixWorld;
      const a = v(...hit.from).applyMatrix4(m);
      const b = v(...hit.to).applyMatrix4(m);
      const len = a.distanceTo(b);
      const g = mergeVertices(new THREE.CapsuleGeometry(hit.radius, Math.max(len, 0.001), 4, 12).deleteAttribute('uv'));
      const q = new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), len > 1e-4 ? b.clone().sub(a).normalize() : v(0, 1, 0));
      g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, v(1, 1, 1)));
      parts.push(g);
    }
    return mergeGeometries(parts)!;
  }
}

function spawn(x = 0, z = 0): TestDummy {
  const char = new Capsules(rig);
  char.root.position.set(x, 0, z);
  scene.add(char.root);
  char.root.updateMatrixWorld(true);
  return char;
}

function step(n: number): void {
  for (let i = 0; i < n; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

const halves = (): Half[] => (gore.sliced as unknown as { halves: Half[] }).halves;
const joints = (): number => physics.world.impulseJoints.len();
const bodies = (): number => physics.world.bodies.len();
/** Joints a peel puts in the world: its two hinges, and a shoulder and an elbow for each loose arm. */
const peelJoints = (p: PeelHinge): number => p.joints.length + p.tops.reduce((n, t) => n + (t.limbs?.length ?? 0) * 2, 0);
const bonePos = (c: TestDummy, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);

/**
 * The owner's cut: from his navel up and out through the far trapezius, the plane holding his front-to-back line, so its
 * normal lies across him square to the navel-to-shoulder line.
 */
function peelPlane(c: TestDummy): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const spine = bonePos(c, B.spine);
  const navel = v(spine.x, spine.y + 0.04, spine.z + 0.1);
  const trap = bonePos(c, B.neck).add(v(-0.1, -0.02, 0));
  const along = trap.clone().sub(navel).normalize();
  const normal = new THREE.Vector3().crossVectors(along, v(0, 0, 1)).normalize();
  return { point: navel, normal };
}

function peel(c: TestDummy, extra?: Partial<DamageInfo>, opts?: NonNullable<DamageInfo['sliceOpts']>): DamageInfo {
  const { point, normal } = peelPlane(c);
  const d: DamageInfo = {
    amount: 200, type: 'slash', point: point.clone(), dir: v(-0.4, 1, 0.2).normalize(), force: 15, source: 'katana', bone: B.spine,
    slicePlaneNormal: normal, sliceOpts: opts ?? { hinge: true, reveal: true }, ...extra,
  };
  gore.slice(c, point, normal, d);
  return d;
}

/** Where a joint's anchor is now, on a piece: its point in the piece's frame, placed by the piece's body. */
function anchorAt(h: Half, local: THREE.Vector3): THREE.Vector3 {
  const p = h.body!.translation();
  const q = h.body!.rotation();
  return local.clone().applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).add(v(p.x, p.y, p.z));
}

/** How far top `i` has turned out from closed about its own axis, against the base, radians. */
function angleOf(p: PeelHinge, i: number, up: THREE.Vector3): number {
  const t = p.tops[i]!;
  const q = t.body!.rotation();
  const qb = p.base.body!.rotation();
  const rel = new THREE.Quaternion(qb.x, qb.y, qb.z, qb.w).invert().multiply(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  // A line square to the (tilted) axis, carried by the turn.
  const axis = p.axes[i]!;
  const e = up.clone().addScaledVector(axis, -up.dot(axis)).normalize();
  const turned = e.clone().applyQuaternion(rel);
  return Math.atan2(e.clone().cross(turned).dot(axis), turned.dot(e));
}

function bodyPos(h: Half): THREE.Vector3 {
  const p = h.body ? h.body.translation() : h.mesh.position;
  return v(p.x, p.y, p.z);
}

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
  physics.flushQueries();
  camera.position.set(0, 1.6, 4);
  const fx = new Proxy({}, {
    get: (_t, k: string) => (k.startsWith('blood') || k === 'lensBlood' ? () => { bloodCalls.push(`fx.${k}`); return null; } : () => null),
  });
  ctx = makeCtx({
    physics,
    render: { scene, camera, lights: { flash() {} }, decals: { add() {}, clear() {}, splat() {} } } as unknown as Ctx['render'],
    fx: fx as unknown as Ctx['fx'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  const g = gore as unknown as { blood: Record<string, unknown> };
  for (const name of ['droplet', 'spray', 'splatRay', 'stainBelow', 'splatterAlong', 'splatterAround', 'bigRay', 'dripFrom', 'splash', 'burst', 'fan', 'sheetBehind', 'soak', 'drag', 'castOff', 'pool', 'placePool', 'bleedAt', 'drip', 'bleed', 'onHit', 'smear']) {
    const own = g.blood[name] as ((...a: unknown[]) => unknown) | undefined;
    if (!own) continue;
    g.blood[name] = function (this: unknown, ...a: unknown[]) {
      bloodCalls.push(`blood.${name}`);
      return own.apply(g.blood, a);
    };
  }
  const start = gore.spurts.start.bind(gore.spurts);
  gore.spurts.start = (...a: Parameters<typeof start>) => {
    bloodCalls.push('spurts.start');
    return start(...a);
  };
});

beforeEach(() => {
  gore.clear();
  for (const c of [...scene.children]) if (c.type === 'Group') scene.remove(c);
  step(1);
  bloodCalls.length = 0;
});
afterAll(() => gore.clear());

describe('the hinge', () => {
  it('makes three pieces and two joints, and both joints leave the world with the pieces', () => {
    const before = joints();
    const bodiesBefore = bodies();
    peel(spawn());
    const p = gore.sliced.lastPeel as PeelHinge;
    expect(p).toBeTruthy();
    expect(halves().length).toBe(3);
    expect(gore.sliced.hinges).toBe(1);
    expect(p.joints.length).toBe(2);
    expect(joints()).toBe(before + peelJoints(p));
    expect(p.base.peel).toBe(p);
    for (const t of p.tops) expect(t.peel).toBe(p);
    // The base is his hips and legs: low; the tops above it, either side of the cut.
    expect(p.base.side.origin.y).toBeLessThan(p.tops[0]!.side.origin.y);
    expect(p.base.side.origin.y).toBeLessThan(p.tops[1]!.side.origin.y);
    step(20);
    gore.clear();
    expect(joints()).toBe(before);
    expect(bodies()).toBe(bodiesBefore);
    expect(gore.sliced.hinges).toBe(0);
    expect(p.base.peel).toBeNull();
  });

  it('holds: each top stays within 2 cm of the base at its joint for a second', () => {
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    let worst = 0;
    for (let f = 0; f < 60; f++) {
      step(1);
      for (let i = 0; i < 2; i++) {
        const t = p.tops[i]!;
        if (!t.body || !p.base.body) continue;
        worst = Math.max(worst, anchorAt(p.base, p.onBase[i]!).distanceTo(anchorAt(t, p.onTop[i]!)));
      }
    }
    expect(p.joints.length).toBe(2);
    expect(worst).toBeLessThan(0.02);
  });

  it('the tops fold out from the cut, each its own way, and open the cut by 60 degrees or more in a second', () => {
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    /** A top's centre in the base's frame, as it was cut: what is left when the whole of him goes over. */
    const inBase = (t: Half) => {
      const qb = p.base.body!.rotation();
      const inv = new THREE.Quaternion(qb.x, qb.y, qb.z, qb.w).invert();
      return bodyPos(t).sub(bodyPos(p.base)).applyQuaternion(inv).add(p.base.side.origin);
    };
    const start = p.tops.map(t => inBase(t));
    const faceAt = (t: Half) => anchorAt(t, t.side.capCenter);
    const faces0 = faceAt(p.tops[0]!).distanceTo(faceAt(p.tops[1]!));
    const startUp = p.up.clone();
    let worst = 0;
    for (let f = 0; f < 60; f++) {
      step(1);
      for (let i = 0; i < 2; i++) worst = Math.max(worst, angleOf(p, i, startUp));
    }
    const opened: number[] = [];
    p.tops.forEach((t, i) => {
      // Down: it folds over, it does not slide up along the cut.
      expect(inBase(t).sub(start[i]!).dot(p.up)).toBeLessThan(0);
      opened.push(angleOf(p, i, startUp));
      expect(opened[i]).toBeGreaterThan(0.5);
    });
    // The cut faces part: their middles 15 cm further apart than they were (each top's turned out its own way).
    expect(faceAt(p.tops[0]!).distanceTo(faceAt(p.tops[1]!)) - faces0).toBeGreaterThan(0.15);
    expect(faceAt(p.tops[0]!).sub(faceAt(p.tops[1]!)).dot(p.out)).toBeGreaterThan(0.1);
    expect(opened[0]! + opened[1]!).toBeGreaterThan(Math.PI / 3);
    // Never past the limit by more than the solver's give.
    expect(worst).toBeLessThanOrEqual(PeelTuning.angle + 0.1);
  });

  it('a hand hanging below his waist goes with its top, a foot stays on the base', () => {
    const c = spawn();
    const hands = [bonePos(c, B.handL), bonePos(c, B.handR)];
    const feet = [bonePos(c, B.footL), bonePos(c, B.footR)];
    peel(c);
    const p = gore.sliced.lastPeel!;
    const inBox = (h: Half, at: THREE.Vector3) => {
      const l = at.clone().sub(h.side.origin);
      return l.x >= h.side.min.x - 0.01 && l.x <= h.side.max.x + 0.01 && l.y >= h.side.min.y - 0.01 && l.y <= h.side.max.y + 0.01
        && l.z >= h.side.min.z - 0.01 && l.z <= h.side.max.z + 0.01;
    };
    for (const hand of hands) expect(p.tops.some(t => inBox(t, hand))).toBe(true);
    for (const foot of feet) expect(inBox(p.base, foot)).toBe(true);
    expect(peelSideOf('forearmL', false)).toBe('top');
    expect(peelSideOf('shinR', true)).toBe('base');
    expect(peelSideOf('abdomen', false)).toBe('base');
  });

  it('lets go once every piece lies calm, or at the time limit: the joints go then, not before', () => {
    const before = joints();
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    step(30);
    expect(joints()).toBe(before + peelJoints(p));
    step(Math.ceil((SliceTuning.maxSimTime + 1) * 60));
    expect(joints()).toBe(before);
    expect(gore.sliced.hinges).toBe(0);
    expect(p.joints.length).toBe(0);
    for (const h of [p.base, ...p.tops]) expect(h.body).toBeNull();
  });
});

describe('the caps and no leak', () => {
  it('no more than maxHinges hinges at once; a body is sliced once, so one hinge a body', () => {
    const before = joints();
    for (let i = 0; i < PeelTuning.maxHinges + 2; i++) peel(spawn(i * 2.5 - 6));
    expect(gore.sliced.hinges).toBe(PeelTuning.maxHinges);
    // Two hinges a live peel; the two let go keep their loose arms (two joints an arm) until their pieces freeze.
    const arms = halves().reduce((n, h) => n + (h.limbs?.length ?? 0), 0);
    expect(joints()).toBe(before + PeelTuning.maxHinges * 2 + arms * 2);
    gore.clear();
    expect(joints()).toBe(before);
  });

  it('50 kills: joints and hinges never past their caps, pieces never past the hard cap, nothing left after a clear', () => {
    const before = joints();
    const bodiesBefore = bodies();
    for (let i = 0; i < 50; i++) {
      peel(spawn((i % 10) * 2.5 - 12, Math.floor(i / 10) * 2.5 - 5));
      step(i % 3 === 0 ? 30 : 3);
      expect(gore.sliced.hinges).toBeLessThanOrEqual(PeelTuning.maxHinges);
      // Hinges at most 2 a peel and 4 peels; loose arms 2 joints an arm, 2 arms a man, on pieces not yet frozen.
      const arms = halves().reduce((n, h) => n + (h.limbs?.length ?? 0), 0);
      expect(joints() - before).toBe(gore.sliced.hinges * 2 + arms * 2);
      expect(arms).toBeLessThanOrEqual(halves().filter(h => h.body).length * 2);
      expect(halves().filter(h => h.sinking < 0).length).toBeLessThanOrEqual(SliceTuning.hardCap);
    }
    step(Math.ceil((SliceTuning.maxSimTime + 1) * 60));
    expect(joints()).toBe(before);
    gore.clear();
    expect(joints()).toBe(before);
    expect(bodies()).toBe(bodiesBefore);
    expect(gore.sliced.hinges).toBe(0);
    expect(halves().length).toBe(0);
  });

  it('a slice with neither option makes no hinge and no joint', () => {
    const before = joints();
    const c = spawn();
    const { point, normal } = peelPlane(c);
    gore.slice(c, point, normal, { amount: 200, type: 'slash', point, dir: v(1, 0, 0), force: 15, source: 'katana', bone: B.spine, slicePlaneNormal: normal });
    expect(gore.sliced.lastPeel).toBeNull();
    expect(gore.sliced.hinges).toBe(0);
    expect(joints()).toBe(before);
    expect(halves().length).toBeGreaterThanOrEqual(2);
  });
});

describe('the reveal', () => {
  it('a fountain out of the belly, two organs and a lung, a loop of gut', () => {
    const chunks = gore.chunks as unknown as { spawn: (...a: unknown[]) => void };
    const own = chunks.spawn.bind(chunks);
    const kinds: string[] = [];
    chunks.spawn = (...a: unknown[]) => {
      kinds.push(a[0] as string);
      own(...a);
    };
    try {
      const ropes = gore.ropes.live;
      peel(spawn());
      expect(bloodCalls.filter(c => c === 'spurts.start').length).toBe(1);
      expect(kinds).toEqual(expect.arrayContaining(['stomach', 'liver', 'lung']));
      // The loop out of the belly; no strand from the head's half (it hung to the floor as a pole).
      expect(gore.ropes.live - ropes).toBe(1);
      // They hang from the pieces and go with them.
      gore.clear();
      expect(gore.ropes.live).toBe(0);
    } finally {
      chunks.spawn = own;
    }
  });

  it('the energy blade: a peel with not one blood call, no guts, no organs', () => {
    const chunks = gore.chunks as unknown as { spawn: (...a: unknown[]) => void };
    const own = chunks.spawn.bind(chunks);
    const kinds: string[] = [];
    chunks.spawn = (...a: unknown[]) => {
      kinds.push(a[0] as string);
      own(...a);
    };
    try {
      const ropes = gore.ropes.live;
      peel(spawn(), { vaporize: true });
      expect(gore.sliced.lastPeel).toBeTruthy();
      step(30);
      expect(bloodCalls).toEqual([]);
      expect(kinds).toEqual([]);
      expect(gore.ropes.live).toBe(ropes);
      // They burn away, and the hinge goes with them.
      step(120);
      expect(gore.sliced.hinges).toBe(0);
    } finally {
      chunks.spawn = own;
    }
  });

  it('ribs: discs where the plane crosses his chest, both sides, none outside it', () => {
    const c = spawn();
    const { point, normal } = peelPlane(c);
    const out: { x: number; y: number; z: number; radius: number }[] = [];
    const n = ribCrossings(c, point, normal, out);
    expect(n).toBeGreaterThanOrEqual(12);
    const chest = bonePos(c, B.chest);
    for (const r of out) {
      expect(Math.abs((r.x - point.x) * normal.x + (r.y - point.y) * normal.y + (r.z - point.z) * normal.z)).toBeLessThan(1e-4);
      expect(Math.hypot(r.x - chest.x, r.z - chest.z)).toBeLessThan(0.2);
    }
  });

  it('the turned lip leaves the piece closed: the rim goes with the skin', () => {
    const g = mergeVertices(new THREE.CapsuleGeometry(0.2, 1.0, 8, 32).deleteAttribute('uv'));
    const r = cutMesh(g, v(0, 0.1, 0), v(0.6, 0.8, 0).normalize(), [], null, 1);
    const side = r.above[0]!;
    const open = (geo: THREE.BufferGeometry) => {
      const pos = geo.getAttribute('position').array as ArrayLike<number>;
      const idx = geo.getIndex()!.array as ArrayLike<number>;
      let x = 0, y = 0, z = 0;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t]! * 3, b = idx[t + 1]! * 3, cc = idx[t + 2]! * 3;
        const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
        const wx = pos[cc]! - pos[a]!, wy = pos[cc + 1]! - pos[a + 1]!, wz = pos[cc + 2]! - pos[a + 2]!;
        x += uy * wz - uz * wy; y += uz * wx - ux * wz; z += ux * wy - uy * wx;
      }
      return Math.hypot(x, y, z) / 2;
    };
    const before = open(side.geometry);
    const moved = flareCut(side);
    expect(moved).toBeGreaterThan(20);
    expect(open(side.geometry)).toBeLessThan(before + 0.002);
    // Merged with itself moved aside: one piece, both its parts' triangles and cut faces.
    const other = cutMesh(g, v(0, -0.2, 0), v(0, 1, 0), [], null, 1).below[0]!;
    const skinA = side.geometry.groups[0]!.count, skinB = other.geometry.groups[0]!.count;
    const capA = side.geometry.groups[1]!.count, capB = other.geometry.groups[1]!.count;
    const m = mergeSides([side, other]);
    expect(m.geometry.groups[0]!.count).toBe(skinA + skinB);
    expect(m.geometry.groups[1]!.count).toBe(capA + capB);
  });
});

describe('the follow-up: heavy fold, faces to the camera, loose arms, prepared ahead, the energy blade\'s seam', () => {
  it('each top takes 0.7 to 1.1 s to fold 90% open, and never opens past its limit', () => {
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    const releaseAt = p.tops[0]!.releaseAt;
    const full: (number | null)[] = [null, null];
    for (let f = 0; f < 120; f++) {
      step(1);
      p.tops.forEach((t, i) => {
        if (!t.body || !p.base.body) return;
        const a = angleOf(p, i, p.up);
        expect(a).toBeLessThanOrEqual(PeelTuning.angle + 0.1);
        if (full[i] === null && a >= 0.9 * PeelTuning.angle) full[i] = ctx.time.elapsed - releaseAt;
      });
    }
    for (const t of full) {
      expect(t).not.toBeNull();
      expect(t!).toBeGreaterThan(0.7);
      expect(t!).toBeLessThan(1.1);
    }
  });

  it('as they open, both cut faces turn towards the camera in front of him', () => {
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    const facing = () => p.tops.map(t => {
      const q = t.body!.rotation();
      const n = t.side.capNormal.clone().applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
      return n.dot(camera.position.clone().sub(anchorAt(t, t.side.capCenter)).normalize());
    });
    const before = facing();
    for (const f of before) expect(Math.abs(f)).toBeLessThan(0.15);
    step(40);
    for (const f of facing()) expect(f).toBeGreaterThan(0.25);
  });

  it('each top has its arm loose on two bodies; the hand swings away from where the top would carry it', () => {
    const c = spawn();
    peel(c);
    const p = gore.sliced.lastPeel!;
    const limbs = p.tops.flatMap(t => t.limbs ?? []);
    expect(limbs.length).toBe(2);
    expect(new Set(limbs.map(l => l.rest.side))).toEqual(new Set([0, 1]));
    // The arm's vertices are the arm's: the hand's end has most of its weight with the forearm.
    for (const l of limbs) expect(l.rest.idx.length).toBeGreaterThan(50);
    let swung = 0;
    for (let f = 0; f < 60; f++) {
      step(1);
      for (const t of p.tops) {
        if (!t.body || !t.limbs) continue;
        for (const l of t.limbs) {
          // Where the top alone would have carried the wrist, against where the forearm has it.
          const rigid = anchorAt(t, l.rest.wrist.clone().sub(t.side.origin));
          const tq = l.fore.rotation();
          const tt = l.fore.translation();
          const loose = l.rest.wrist.clone().sub(l.cf).applyQuaternion(new THREE.Quaternion(tq.x, tq.y, tq.z, tq.w)).add(v(tt.x, tt.y, tt.z));
          swung = Math.max(swung, rigid.distanceTo(loose));
          // Held at the shoulder.
          const ut = l.upper.translation();
          const uq = l.upper.rotation();
          const sh = l.rest.shoulder.clone().sub(l.cu).applyQuaternion(new THREE.Quaternion(uq.x, uq.y, uq.z, uq.w)).add(v(ut.x, ut.y, ut.z));
          expect(sh.distanceTo(anchorAt(t, l.rest.shoulder.clone().sub(t.side.origin)))).toBeLessThan(0.03);
        }
      }
    }
    expect(swung).toBeGreaterThan(0.08);
    // The vertices follow: nothing is lost or thrown to infinity.
    for (const t of p.tops) {
      const pos = t.side.geometry.getAttribute('position').array as Float32Array;
      for (let i = 0; i < pos.length; i++) expect(Number.isFinite(pos[i]!)).toBe(true);
    }
  });

  it('a precut peel is taken whole, the same pieces as a fresh one, and the kill does far less work', () => {
    const fresh = spawn(-2);
    let t = performance.now();
    peel(fresh);
    const freshMs = performance.now() - t;
    expect(gore.sliced.lastPeelFrom).toBe('fresh');
    const freshCounts = halves().map(h => h.side.geometry.getAttribute('position').count).sort();
    gore.clear();
    step(1);
    const c = spawn(-2);
    const { point, normal } = peelPlane(c);
    gore.precut(c, [{ point, normal }], { hinge: true, reveal: true });
    step(4);
    t = performance.now();
    peel(c);
    const precutMs = performance.now() - t;
    expect(gore.sliced.lastPeelFrom).toBe('precut');
    expect(halves().map(h => h.side.geometry.getAttribute('position').count).sort()).toEqual(freshCounts);
    expect(precutMs).toBeLessThan(freshMs * 0.5);
    // Moved 2 cm since, it is cut afresh; and nothing is left behind either way.
    gore.clear();
    step(1);
    const d = spawn(2);
    const pl = peelPlane(d);
    gore.precut(d, [pl], { hinge: true, reveal: true });
    step(4);
    d.root.position.x += 0.03;
    d.root.updateMatrixWorld(true);
    peel(d);
    expect(gore.sliced.lastPeelFrom).toBe('fresh');
    expect(gore.sliced.precuts).toBe(0);
  });

  it('the stages a frame: bake, waist, split, arms', () => {
    const c = spawn();
    const { point, normal } = peelPlane(c);
    gore.precut(c, [{ point, normal }], { hinge: true });
    const job = (gore.sliced as unknown as { peelJobs: PeelBuild[] }).peelJobs[0]!;
    expect(job.stage).toBe(0);
    step(1);
    // Past the waist (with no real insides, straight on to the split: TestDummy has none).
    expect(job.stage).toBeGreaterThan(0);
    expect(job.finished).toBe(false);
    step(1);
    expect(job.finished).toBe(false);
    step(1);
    expect(job.finished).toBe(true);
  });

  it('the energy blade: only the diagonal glows; the base burns with no seam on its hidden waist, and no arm hangs loose', () => {
    peel(spawn(), { vaporize: true });
    const p = gore.sliced.lastPeel!;
    const far = (h: Half) => {
      const pl = h.sear!.plane;
      const pos = h.side.geometry.getAttribute('position').array as Float32Array;
      let near = Infinity;
      for (let i = 0; i < pos.length; i += 3) near = Math.min(near, Math.abs(pos[i]! * pl.x + pos[i + 1]! * pl.y + pos[i + 2]! * pl.z - pl.w));
      return near;
    };
    expect(far(p.base)).toBeGreaterThan(10);
    for (const t of p.tops) {
      expect(far(t)).toBeLessThan(0.01);
      expect(t.limbs).toBeNull();
    }
  });
});

describe('review fix round (Sol on f416b35f3)', () => {
  const capIndices = (): number => halves().reduce((n, h) => n + (h.side.geometry.groups[1]?.count ?? 0), 0);
  const along = (n: THREE.Vector3) => v(-n.y, n.x, 0).normalize();

  it('1: a precut whose hinge would sit elsewhere (the kill point 12 cm along the same plane) is cut afresh, the waist at the hinge', () => {
    const c = spawn();
    const { point, normal } = peelPlane(c);
    gore.precut(c, [{ point, normal }], { hinge: true, reveal: true });
    step(4);
    const moved = point.clone().addScaledVector(along(normal), 0.12);
    gore.slice(c, moved, normal, {
      amount: 200, type: 'slash', point: moved.clone(), dir: v(0, 1, 0), force: 15, source: 'katana', bone: B.spine,
      slicePlaneNormal: normal, sliceOpts: { hinge: true, reveal: true },
    });
    const p = gore.sliced.lastPeel!;
    // The base's cut face lies on the waist plane through the joints' centre.
    const cap = p.base.side.capCenter.clone().add(p.base.side.origin);
    expect(Math.abs(cap.clone().sub(p.centre).dot(p.up))).toBeLessThan(0.01);
    expect(gore.sliced.lastPeelFrom).toBe('fresh');
  });

  it('2: an arm bent while the precut works and put back is not taken from the bent pose', () => {
    const arm = (): { wrist: THREE.Vector3; angle: number } => {
      const l = gore.sliced.lastPeel!.tops.flatMap(t => t.limbs ?? []).find(x => x.rest.side === 0)!;
      return { wrist: l.rest.wrist.clone(), angle: l.rest.elbowAngle };
    };
    peel(spawn());
    const fresh = arm();
    gore.clear();
    for (const k of [...scene.children]) if (k.type === 'Group') scene.remove(k);
    step(1);
    const c = spawn();
    const { point, normal } = peelPlane(c);
    gore.precut(c, [{ point, normal }], { hinge: true, reveal: true });
    const fore = c.bones[B.foreArmL]!;
    const was = fore.quaternion.clone();
    fore.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), -1.2));
    c.root.updateMatrixWorld(true);
    step(3);
    fore.quaternion.copy(was);
    c.root.updateMatrixWorld(true);
    peel(c);
    const got = arm();
    expect(got.wrist.distanceTo(fresh.wrist)).toBeLessThan(0.01);
    expect(Math.abs(got.angle - fresh.angle)).toBeLessThan(0.02);
  });

  it('3: fifteen energy peels before the clock moves never hold more than the hard cap, burning pieces counted', () => {
    for (let i = 0; i < 15; i++) {
      peel(spawn((i % 5) * 2.5 - 5, Math.floor(i / 5) * 2.5 - 2.5), { vaporize: true });
      const live = halves().filter(h => h.sinking < 0);
      expect(live.length).toBeLessThanOrEqual(SliceTuning.hardCap);
      expect(live.filter(h => h.body).length).toBeLessThanOrEqual(SliceTuning.hardCap);
    }
  });

  it('4: with old pieces culled out of sight, the next peel still hands all three pieces to the reveal', () => {
    const sliced = gore.sliced as unknown as { inView: ((at: THREE.Vector3, r: number) => boolean) | null };
    sliced.inView = () => false;
    try {
      for (let i = 0; i < 9; i++) peel(spawn((i % 5) * 2.5 - 5, Math.floor(i / 5) * 2.5 - 2.5));
      step(450);
      bloodCalls.length = 0;
      peel(spawn(0, 4));
      expect(gore.sliced.lastPeel).toBeTruthy();
      expect(bloodCalls.filter(c => c === 'spurts.start').length).toBe(1);
    } finally {
      sliced.inView = null;
    }
  });

  it('5: a reveal-only precut has the rib discs a fresh reveal has', () => {
    const c = spawn();
    const { point, normal } = peelPlane(c);
    peel(c, undefined, { reveal: true });
    const fresh = capIndices();
    gore.clear();
    for (const k of [...scene.children]) if (k.type === 'Group') scene.remove(k);
    step(1);
    const d = spawn();
    gore.precut(d, [{ point, normal }], { reveal: true });
    step(4);
    peel(d, undefined, { reveal: true });
    expect(gore.sliced.lastKatana).toBe('precut');
    expect(capIndices()).toBe(fresh);
  });
});

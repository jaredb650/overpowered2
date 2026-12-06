/**
 * The peel and a katana execution's one-plane cut with the real insides (the katana slice's posed skeleton and organs) on a
 * real husk body: the merge rules for the two lines of work.
 * 1. One set of organs: a revealed kill throws its organs (`revealCut`) and plans no default spill, and the organs it
 *    throws are not drawn inside him too; its gut loop unspools out of the base's opened belly.
 * 2. No ragdoll fight: a piece on a peel's hinge is never handed to a `Rag`.
 * 3. Real insides in the peel's faces: the base's waist and both tops' diagonal faces are open cavities with his insides
 *    cut on them, and his ribs are not drawn as bone discs.
 * And a one-plane katana cut (the rising split, the spin cut) shows his insides, holds, then parts, then spills.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { parseModel } from '../characters/model';
import { buildInterior, measureBody, Organ } from '../characters/anatomy/build';
import { Character, type ArchetypeData } from '../characters/Character';
import { HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, type Gore } from './index';
import type { Half } from './sliced';
import { PeelBuild, revealedOrgans } from './peelBuild';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let huskData: ArchetypeData;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);

function buildHusk(time: { elapsed: number }): ArchetypeData {
  const def = archetypeById('husk');
  const rig = rigFor(def);
  const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/husk.bin'));
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const skel = model.meta.skeleton;
  const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = skel.map(() => []);
  for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
  const measure = measureBody(model, rig, bindPositions);
  const mat = new THREE.MeshStandardMaterial();
  return {
    id: 'husk', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
    interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
    interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
    flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time, boneCount: skel.length, bindInverses, bindPositions, children,
    acquireLimb() {
      throw new Error('unused');
    },
  };
}

function spawn(x = 0, z = 0): Character {
  const c = new Character(huskData);
  c.reset();
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

function step(n: number): void {
  for (let i = 0; i < n; i++) {
    ctx.time.tick(1 / 60);
    physics.step(ctx.time.dt);
    gore.update();
  }
}

const halves = (): Half[] => (gore.sliced as unknown as { halves: Half[] }).halves;
const bonePos = (c: Character, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);

/** The gut-and-rip's cut: from his navel up and out through a trapezius, holding his front-to-back line. */
function peelPlane(c: Character): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const spine = bonePos(c, B.spine);
  const fwd = new THREE.Vector3().setFromMatrixColumn(c.root.matrixWorld, 2).normalize();
  const navel = spine.clone().addScaledVector(fwd, 0.1).add(v(0, 0.04, 0));
  const trap = bonePos(c, B.neck).add(v(-0.1, -0.02, 0));
  const along = trap.clone().sub(navel).normalize();
  return { point: navel, normal: new THREE.Vector3().crossVectors(along, fwd).normalize() };
}

function peel(c: Character, opts: NonNullable<DamageInfo['sliceOpts']> = { hinge: true, reveal: true }): void {
  const { point, normal } = peelPlane(c);
  gore.slice(c, point, normal, {
    amount: 200, type: 'slash', point: point.clone(), dir: v(-0.4, 1, 0.2).normalize(), force: 15, source: 'katana', bone: B.spine,
    slicePlaneNormal: normal, sliceOpts: opts,
  });
}

/** Every organ thrown as a loose chunk while `run` runs, by kind. */
function organsThrown(run: () => void): Record<string, number> {
  const chunks = gore.chunks as unknown as { spawn: (...a: unknown[]) => void };
  const own = chunks.spawn.bind(chunks);
  const out: Record<string, number> = {};
  chunks.spawn = (...a: unknown[]) => {
    const kind = a[0] as string;
    if (kind === 'stomach' || kind === 'liver' || kind === 'lung' || kind === 'heart' || kind === 'brain') out[kind] = (out[kind] ?? 0) + 1;
    return own(...a);
  };
  try {
    run();
  } finally {
    chunks.spawn = own;
  }
  return out;
}

beforeAll(async () => {
  physics = await Physics.create();
  camera.position.set(0, 1.5, 3);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);
  ctx = makeCtx({
    physics,
    render: { scene, camera, lights: { flash() {} }, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  huskData = buildHusk(ctx.time);
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

beforeEach(() => {
  gore.clear();
  for (const c of [...scene.children]) if (c.type === 'Group') scene.remove(c);
  step(1);
});
afterAll(() => gore.clear());

describe('the peel with real insides (rule 3)', () => {
  it('the base and both tops carry his cut insides; the base\'s waist and the tops\' diagonal faces are open', () => {
    peel(spawn());
    const p = gore.sliced.lastPeel!;
    expect(p).toBeTruthy();
    expect(p.base.interior).not.toBeNull();
    for (const t of p.tops) expect(t.interior).not.toBeNull();
    expect(p.base.side.hasCavity).toBe(true);
    expect(p.tops.some(t => t.side.hasCavity === true)).toBe(true);
    // The lining is drawn: three materials on an open piece.
    expect((p.base.mesh.material as THREE.Material[]).length).toBe(3);
    for (const h of [p.base, ...p.tops]) {
      const g = h.interior!.geometry;
      expect(g.getIndex()!.count).toBeGreaterThan(300);
      // In the piece's own frame: near its origin, not where he stood in the world.
      g.computeBoundingSphere();
      expect(g.boundingSphere!.center.length()).toBeLessThan(0.6);
    }
  });

  it('his arms\' bones are not in the tops\' insides (the arms hang loose and bend)', () => {
    const c = spawn();
    peel(c);
    const p = gore.sliced.lastPeel!;
    for (const t of p.tops) {
      if (!t.limbs) continue;
      const pos = t.interior!.geometry.getAttribute('position').array as Float32Array;
      const o = t.side.origin;
      for (const l of t.limbs) {
        // Nothing of his insides lies along the forearm, past the elbow.
        const elbow = l.rest.elbow, wrist = l.rest.wrist;
        const axis = wrist.clone().sub(elbow);
        const len = axis.length();
        axis.normalize();
        let along = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const w = v(pos[i]! + o.x, pos[i + 1]! + o.y, pos[i + 2]! + o.z).sub(elbow);
          const s = w.dot(axis);
          if (s > 0.03 && s < len && w.addScaledVector(axis, -s).length() < l.rest.rf) along++;
        }
        expect(along).toBe(0);
      }
    }
  });

  it('a precut peel with insides is taken whole, in six stages, and the kill only places it', () => {
    const fresh = spawn(-2);
    peel(fresh);
    expect(gore.sliced.lastPeelFrom).toBe('fresh');
    const freshTris = [gore.sliced.lastPeel!.base, ...gore.sliced.lastPeel!.tops].map(h => h.interior!.geometry.getIndex()!.count).sort();
    gore.clear();
    step(1);
    const c = spawn(-2);
    const { point, normal } = peelPlane(c);
    gore.precut(c, [{ point, normal }], { hinge: true, reveal: true });
    const job = (gore.sliced as unknown as { peelJobs: PeelBuild[] }).peelJobs[0]!;
    expect(job.insides).not.toBeNull();
    step(PeelBuild.STAGES - 1);
    expect(job.finished).toBe(false);
    step(1);
    expect(job.finished).toBe(true);
    peel(c);
    expect(gore.sliced.lastPeelFrom).toBe('precut');
    const tris = [gore.sliced.lastPeel!.base, ...gore.sliced.lastPeel!.tops].map(h => h.interior!.geometry.getIndex()!.count).sort();
    expect(tris).toEqual(freshTris);
  });

  it('the energy blade\'s peel has no insides, as before', () => {
    peel(spawn(), { hinge: true, reveal: true });
    gore.clear();
    step(1);
    const c = spawn();
    const { point, normal } = peelPlane(c);
    gore.slice(c, point, normal, {
      amount: 200, type: 'slash', point: point.clone(), dir: v(0, 1, 0), force: 15, source: 'katana', bone: B.spine,
      slicePlaneNormal: normal, sliceOpts: { hinge: true, reveal: true }, vaporize: true,
    });
    const p = gore.sliced.lastPeel!;
    for (const h of [p.base, ...p.tops]) {
      expect(h.interior).toBeNull();
      expect(h.side.hasCavity ?? false).toBe(false);
    }
  });
});

describe('one set of organs (rule 1)', () => {
  it('a revealed peel throws one stomach, one liver and one lung, spills nothing of its own, and draws none of them inside', () => {
    const c = spawn();
    let spills = 0;
    const sliced = gore.sliced as unknown as { onSpill: ((e: unknown) => void) | null };
    const own = sliced.onSpill;
    sliced.onSpill = e => {
      spills++;
      own?.(e);
    };
    try {
      const thrown = organsThrown(() => {
        peel(c);
        step(120);
      });
      expect(thrown).toEqual({ stomach: 1, liver: 1, lung: 1 });
      expect(spills).toBe(0);
    } finally {
      sliced.onSpill = own;
    }
    // What `revealCut` throws is left out of his insides (stomach, liver, his left lung), so it is not there twice.
    const mask = revealedOrgans(0);
    expect(mask & (1 << Organ.stomach)).toBeTruthy();
    expect(mask & (1 << Organ.liver)).toBeTruthy();
    expect(mask & (1 << Organ.lungL)).toBeTruthy();
    expect(mask & (1 << Organ.heart)).toBe(0);
  });

  it('the revealed peel\'s insides are smaller by the organs thrown', () => {
    const a = spawn(-2);
    const b = spawn(2);
    // Two bodies cut alike, one revealed and one not: the revealed one's insides are missing what it threw.
    peel(a, { hinge: true });
    const plain = [gore.sliced.lastPeel!.base, ...gore.sliced.lastPeel!.tops].reduce((n, h) => n + (h.interior?.geometry.getIndex()!.count ?? 0), 0);
    peel(b, { hinge: true, reveal: true });
    const revealed = [gore.sliced.lastPeel!.base, ...gore.sliced.lastPeel!.tops].reduce((n, h) => n + (h.interior?.geometry.getIndex()!.count ?? 0), 0);
    expect(revealed).toBeLessThan(plain);
  });

  it('the belly\'s gut loop is on the base, coiled, and pays out of it', () => {
    const ropes = gore.ropes as unknown as { hang: (...a: unknown[]) => void };
    const own = ropes.hang.bind(ropes);
    const calls: unknown[][] = [];
    ropes.hang = (...a: unknown[]) => {
      calls.push(a);
      return own(...a);
    };
    try {
      peel(spawn());
    } finally {
      ropes.hang = own;
    }
    const p = gore.sliced.lastPeel!;
    expect(calls).toHaveLength(1);
    const [target, , owner, , end, opts] = calls[0]! as [THREE.Object3D, unknown, THREE.Object3D, unknown, unknown, Record<string, unknown>];
    expect(target).toBe(p.base.mesh);
    expect(owner).toBe(p.base.mesh);
    expect(end).toBeInstanceOf(THREE.Vector3);
    expect(opts.coiled).toBe(true);
    expect(opts.payOut).toBe(0.26);
    expect(opts.spillDir).toBeInstanceOf(THREE.Vector3);
    expect(opts.inwardDir).toBeInstanceOf(THREE.Vector3);
    expect(typeof opts.spillSpeed).toBe('number');
  });
});

describe('no ragdoll fight (rule 2)', () => {
  it('a hinged piece is never handed to a ragdoll, even one made ready for it', () => {
    peel(spawn(), { hinge: true, reveal: true, hold: 0.2 });
    const p = gore.sliced.lastPeel!;
    // As if the slice had readied a rag handoff for them: the hinge must still keep them.
    for (const h of [p.base, ...p.tops]) (h as unknown as { ragPrep: unknown }).ragPrep = { bogus: true };
    for (let f = 0; f < 90; f++) {
      step(1);
      for (const h of [p.base, ...p.tops]) {
        expect(h.rag).toBeNull();
        expect(h.ragAt).toBe(0);
      }
    }
    expect(gore.sliced.ragCount).toBe(0);
    expect(p.joints.length).toBe(2);
  });
});

describe('a katana execution\'s one-plane cut with the insides (the rising split, the spin cut)', () => {
  it('shows his insides, holds still, parts, and spills only once it parts; never a ragdoll', () => {
    const c = spawn();
    const point = bonePos(c, B.spine).lerp(bonePos(c, B.chest), 0.3);
    const normal = v(1, 0.15, 0.1).normalize();
    let spills = 0;
    const sliced = gore.sliced as unknown as { onSpill: ((e: unknown) => void) | null };
    const own = sliced.onSpill;
    sliced.onSpill = e => {
      spills++;
      own?.(e);
    };
    try {
      gore.precut(c, [{ point, normal }]);
      step(2);
      gore.slice(c, point, normal, {
        amount: 200, type: 'slash', point: point.clone(), dir: v(0, 1, 0), force: 50, source: 'katana', bone: B.spine,
        slicePlaneNormal: normal, sliceOpts: { hold: 0.3, part: 1.2, slide: 0.8 },
      });
      expect(gore.sliced.lastKatana).toBe('precut');
      const made = halves().slice();
      expect(made.length).toBeGreaterThanOrEqual(2);
      expect(made.filter(h => h.interior !== null).length).toBeGreaterThanOrEqual(2);
      expect(made.some(h => h.side.hasCavity === true)).toBe(true);
      const at = made.map(h => h.mesh.position.clone());
      step(15);
      // Held: nothing moved, nothing spilt.
      made.forEach((h, i) => expect(h.mesh.position.distanceTo(at[i]!)).toBeLessThan(0.002));
      expect(spills).toBe(0);
      step(20);
      expect(spills).toBe(1);
      expect(made.some((h, i) => h.mesh.position.distanceTo(at[i]!) > 0.02)).toBe(true);
      step(60);
      for (const h of made) expect(h.rag).toBeNull();
    } finally {
      sliced.onSpill = own;
    }
  });

  it('revealed, a one-plane cut throws its organs and spills none of its own', () => {
    const c = spawn();
    const point = bonePos(c, B.spine).lerp(bonePos(c, B.chest), 0.3);
    const normal = v(1, 0.15, 0.1).normalize();
    let spills = 0;
    const sliced = gore.sliced as unknown as { onSpill: ((e: unknown) => void) | null };
    const own = sliced.onSpill;
    sliced.onSpill = e => {
      spills++;
      own?.(e);
    };
    try {
      const thrown = organsThrown(() => {
        gore.slice(c, point, normal, {
          amount: 200, type: 'slash', point: point.clone(), dir: v(0, 1, 0), force: 50, source: 'katana', bone: B.spine,
          slicePlaneNormal: normal, sliceOpts: { hold: 0.2, reveal: true },
        });
        step(90);
      });
      expect(spills).toBe(0);
      expect(thrown).toEqual({ stomach: 1, liver: 1, lung: 1 });
    } finally {
      sliced.onSpill = own;
    }
  });
});

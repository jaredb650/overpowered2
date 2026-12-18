/**
 * The cleave (`sliceOpts.cleave`, gore/cleave.ts) on real Rapier with a capsule man: cut down the middle but held exactly
 * where he stood, opened by hand from the cut's low end up, then let go as two whole halves that go apart. And the plates a
 * cleave splits.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { splitGeometry, type CleaveHold } from './cleave';
import { createGoreSystem, type Gore } from './index';
import type { Half } from './sliced';
import { TestDummy } from './testDummy';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rig = humanoidRig('cleave');

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const bloodCalls: string[] = [];

/** A man baked as a closed capsule on each bone's hit capsule, skinned to it (the dummy's own bake stands him twice as tall). */
class Capsules extends TestDummy {
  override bakePose(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    const defs = this.rig.bones;
    for (let i = 0; i < defs.length; i++) {
      const hit = defs[i]!.hit;
      if (!hit) continue;
      const m = this.bones[i]!.matrixWorld;
      const a = v(...hit.from).applyMatrix4(m);
      const b = v(...hit.to).applyMatrix4(m);
      const len = a.distanceTo(b);
      const g = mergeVertices(new THREE.CapsuleGeometry(hit.radius, Math.max(len, 0.001), 4, 12).deleteAttribute('uv'));
      const q = new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), len > 1e-4 ? b.clone().sub(a).normalize() : v(0, 1, 0));
      g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, v(1, 1, 1)));
      const n = g.getAttribute('position').count;
      const si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
      for (let k = 0; k < n; k++) {
        si[k * 4] = i;
        sw[k * 4] = 255;
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
      parts.push(g);
    }
    return mergeGeometries(parts)!;
  }
}

function spawn(): TestDummy {
  const char = new Capsules(rig);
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
const bonePos = (c: TestDummy, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);
/** Every vertex of a half in the world, as it is drawn. */
function world(h: Half): THREE.Vector3[] {
  h.mesh.updateMatrixWorld(true);
  const p = h.side.geometry.getAttribute('position') as THREE.BufferAttribute;
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(h.mesh.matrixWorld));
}
const centreX = (h: Half): number => {
  const w = world(h);
  return w.reduce((s, q) => s + q.x, 0) / w.length;
};

/** The cleave of a man facing +Z: the middle plane, +x (his left) the first half. */
function cleave(c: TestDummy, extra: Partial<DamageInfo> = {}, ahead = true): CleaveHold {
  const point = bonePos(c, B.chest);
  const normal = v(1, 0, 0);
  if (ahead) {
    gore.precut(c, [{ point, normal }], { cleave: true });
    step(4);
  }
  const d: DamageInfo = {
    amount: 400, type: 'slash', point: point.clone(), dir: v(0, -1, -0.2).normalize(), force: 8, source: 'execute_katanaBisect',
    bone: B.chest, slicePlaneNormal: normal, sliceOpts: { cleave: true }, ...extra,
  };
  gore.slice(c, point, normal, d);
  return gore.cleaveHold()!;
}

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
  physics.flushQueries();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.6, 1.1);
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
});

beforeEach(() => {
  gore.clear();
  for (const c of [...scene.children]) if (c.type === 'Group') scene.remove(c);
  step(1);
  bloodCalls.length = 0;
});
afterAll(() => gore.clear());

describe('the cleave', () => {
  it('cuts him in two down the middle from the cut worked out ahead, and holds both exactly where he stood', () => {
    const c = spawn();
    const hold = cleave(c);
    expect((gore.sliced as unknown as { lastCleaveFrom: string }).lastCleaveFrom).toBe('precut');
    expect(hold).toBeTruthy();
    expect(halves()).toHaveLength(2);
    const before = halves().map(h => h.mesh.position.clone());
    // Half 0 his left (+x), half 1 his right, each from his head to his feet.
    for (const [i, h] of hold.halves.entries()) {
      const w = world(h);
      const side = i === 0 ? 1 : -1;
      for (const q of w) expect(q.x * side).toBeGreaterThan(-0.012);
      expect(Math.max(...w.map(q => q.y))).toBeGreaterThan(1.7);
      expect(Math.min(...w.map(q => q.y))).toBeLessThan(0.12);
    }
    // A second and more: neither half has moved a millimetre.
    step(90);
    halves().forEach((h, i) => expect(h.mesh.position.distanceTo(before[i]!)).toBeLessThan(0.001));
  });

  it('opens from the low end up: nothing under it moves, the crown parts widest', () => {
    const c = spawn();
    const hold = cleave(c);
    const rest = hold.halves.map(world);
    hold.open({ depth: 1.2, slit: 0.006, top: 0.07, yaw: 0.35 });
    for (const [i, h] of hold.halves.entries()) {
      const side = i === 0 ? 1 : -1;
      const now = world(h);
      let highest = 0, highestMove = 0, middleMove = 0;
      now.forEach((q, k) => {
        const was = rest[i]![k]!;
        if (was.y <= 1.2) expect(q.distanceTo(was)).toBeLessThan(1e-5);
        else {
          // Away from the cut, never across it.
          expect((q.x - was.x) * side).toBeGreaterThanOrEqual(-1e-6);
          if (was.y > highest) {
            highest = was.y;
            highestMove = (q.x - was.x) * side;
          }
          if (Math.abs(was.y - 1.35) < 0.05) middleMove = Math.max(middleMove, (q.x - was.x) * side);
        }
      });
      expect(highestMove).toBeGreaterThan(0.05);
      expect(highestMove).toBeGreaterThan(middleMove);
    }
    // Shut again it is him as cut.
    hold.open({ depth: 5, slit: 0, top: 0, yaw: 0 });
    hold.halves.forEach((h, i) => world(h).forEach((q, k) => expect(q.distanceTo(rest[i]![k]!)).toBeLessThan(1e-5)));
  });

  it('only bridges the part the blade has actually opened, and clears the strands with the scene', () => {
    const hold = cleave(spawn());
    step(2);
    expect(scene.getObjectByName('gore.sliceStrands')).toBeUndefined();
    hold.open({ depth: 1.25, slit: 0.008, top: 0.045, yaw: 0.06 });
    step(1);
    const mesh = scene.getObjectByName('gore.sliceStrands') as THREE.Mesh;
    const g = mesh.geometry;
    expect(g.drawRange.count).toBeGreaterThan(0);
    let low = Infinity;
    for (let i = 0; i < g.drawRange.count; i++) low = Math.min(low, g.getAttribute('position').getY(g.index!.getX(i)));
    expect(low).toBeGreaterThan(1.21);
    gore.clear();
    expect(mesh.parent).toBeNull();
  });

  it('rocks back and gives down under a blow, both halves together and still whole, and comes back', () => {
    const c = spawn();
    const hold = cleave(c);
    const rest = hold.halves.map(world);
    hold.quiver(0, 0, 0.022, 0.018);
    for (const [i, h] of hold.halves.entries()) {
      const now = world(h);
      const top = rest[i]!.reduce((best, q, k) => (q.y > rest[i]![best]!.y ? k : best), 0);
      // The crown thrown back (away from his front, +z) a few centimetres, everything a little lower, nothing across the cut.
      expect(now[top]!.z - rest[i]![top]!.z).toBeLessThan(-0.025);
      now.forEach((q, k) => {
        expect(Math.abs(q.x - rest[i]![k]!.x)).toBeLessThan(1e-5);
        expect(q.y).toBeLessThan(rest[i]![k]!.y);
      });
    }
    hold.quiver(0, 0);
    hold.halves.forEach((h, i) => world(h).forEach((q, k) => expect(q.distanceTo(rest[i]![k]!)).toBeLessThan(1e-5)));
  });

  it('stays whole until it is let go, then all of him goes apart, each half to its own side', () => {
    const c = spawn();
    const hold = cleave(c);
    const was = hold.halves.map(centreX);
    step(30);
    expect(hold.halves.map(centreX)).toEqual(was.map(x => expect.closeTo(x, 3)));
    gore.partCleave(1);
    expect(gore.cleaveHold()).toBeNull();
    step(30);
    const [left, right] = hold.halves;
    const gap = (h: Half) => (h.rag ? h.p.x : centreX(h));
    expect(gap(left!)).toBeGreaterThan(was[0]! + 0.12);
    expect(gap(right!)).toBeLessThan(was[1]! - 0.12);
    // They go down as ragdolls once they have tipped apart.
    step(30);
    expect(hold.halves.filter(h => h.rag).length).toBe(2);
  });

  it('spills him at the parting and not before', () => {
    const c = spawn();
    cleave(c);
    const before = bloodCalls.length;
    step(30);
    expect(bloodCalls.length).toBe(before);
    expect(gore.spurts.pumping).toBe(0);
    gore.partCleave(1);
    expect(bloodCalls.length).toBeGreaterThan(before + 3);
    step(2);
    expect(gore.spurts.pumping).toBe(2);
    step(30);
    expect(gore.spurts.pumping).toBe(2);
  });

  it('is cut afresh with no precut, and the energy blade holds it without burning it away first', () => {
    const c = spawn();
    const hold = cleave(c, { vaporize: true }, false);
    expect((gore.sliced as unknown as { lastCleaveFrom: string }).lastCleaveFrom).toBe('fresh');
    step(120);
    expect(halves()).toHaveLength(2);
    hold.halves.forEach(h => expect(h.vapor).toBe(-1));
    bloodCalls.length = 0;
    gore.partCleave(1);
    hold.halves.forEach(h => expect(h.vapor).toBeGreaterThan(0));
    expect(bloodCalls).toEqual([]);
  });

  it('goes with a new run, leaving nothing hanging in the world', () => {
    const c = spawn();
    cleave(c);
    gore.clear();
    expect(gore.cleaveHold()).toBeNull();
    expect(halves()).toHaveLength(0);
    expect(scene.children.filter(o => o.name === 'cleave')).toHaveLength(0);
  });
});

describe('splitting a plate', () => {
  it('gives each side its own part, with the inner face of a one-sided shell', () => {
    const box = new THREE.BoxGeometry(0.4, 0.2, 0.2);
    const matrix = new THREE.Matrix4().makeTranslation(0, 1, 0);
    const origins = [v(0.1, 1, 0), v(-0.1, 1, 0)] as const;
    const [a, b] = splitGeometry(box, matrix, v(0, 1, 0), v(1, 0, 0), origins, false);
    for (const [g, side, o] of [[a, 1, origins[0]], [b, -1, origins[1]]] as const) {
      const p = g!.getAttribute('position');
      expect(p.count).toBeGreaterThan(0);
      let far = 0;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + o.x;
        expect(x * side).toBeGreaterThanOrEqual(-1e-6);
        far = Math.max(far, x * side);
      }
      expect(far).toBeCloseTo(0.2, 5);
    }
    const [two] = splitGeometry(box, matrix, v(0, 1, 0), v(1, 0, 0), origins, true);
    expect(two!.getAttribute('position').count).toBe(a!.getAttribute('position').count * 2);
  });
});

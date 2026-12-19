import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import { bowelProfile, colonProfile } from './bowel';
import { buildFlesh } from './organs';
import { RopeField, RopeTuning } from './rope';

describe('bowel geometry', () => {
  it('keeps the small bowel slender and the colon wider with deeper, more frequent folds', () => {
    const color = new THREE.Color();
    function widths(profile: typeof bowelProfile) {
      const r = Array.from({ length: 64 }, (_, i) => profile(i, 1, 0, color) * RopeTuning.wallRadius * 2);
      return {
        mean: r.reduce((a, b) => a + b) / r.length,
        range: Math.max(...r) - Math.min(...r),
        folds: r.filter((v, i) => v < r[i - 1]! && v < r[i + 1]!).length,
      };
    }
    const small = widths(bowelProfile), large = widths(colonProfile);
    expect(small.mean).toBeGreaterThan(0.024);
    expect(small.mean).toBeLessThan(0.03);
    expect(large.mean).toBeGreaterThan(small.mean * 1.5);
    expect(large.range).toBeGreaterThan(small.range);
    expect(large.folds).toBeGreaterThan(small.folds);
  });

  it('retains folds after payout, hands off both ends, and clears the colon on slot reuse', async ({ onTestFinished }) => {
    const physics = await Physics.create();
    onTestFinished(() => physics.world.free());
    const scene = new THREE.Scene();
    const ctx = makeCtx({ physics, render: { scene, camera: new THREE.PerspectiveCamera() } as unknown as Ctx['render'] });
    const field = new RopeField(ctx, new BloodField(ctx));
    const owner = new THREE.Group(), next = new THREE.Group();
    scene.add(owner, next);
    owner.position.y = 1;
    const a = new THREE.Vector3(-0.05, 0, 0), b = new THREE.Vector3(0.05, -0.02, 0);
    field.hang(owner, a, owner, 1, b, { coiled: true });
    const tick = () => { ctx.time.tick(1 / 60); field.update(1 / 60); };
    for (let i = 0; i < 120; i++) tick();
    const g = (scene.getObjectByName('gore.guts') as THREE.Mesh).geometry;
    const p = g.getAttribute('position');
    const count = p.count / RopeTuning.max;
    const sides = g.getIndex()!.getX(2);
    const point = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
    const centre = (i: number) => {
      const sum = new THREE.Vector3();
      for (let j = 0; j < sides; j++) sum.add(point(i + j));
      return sum.divideScalar(sides);
    };
    expect(field.reanchor(owner, next, next)).toBe(1);
    tick();
    expect(centre(0).distanceTo(owner.localToWorld(a))).toBeLessThan(0.005);
    expect(centre(count - sides).distanceTo(owner.localToWorld(b))).toBeLessThan(0.005);
    // A plain U only changes vertical direction once.
    let turns = 0, sign = 0;
    for (let i = sides; i < count; i += sides) {
      const dy = centre(i).y - centre(i - sides).y;
      if (Math.abs(dy) < 0.002) continue;
      if (dy * sign < 0) turns++;
      sign = Math.sign(dy);
    }
    expect(turns).toBeGreaterThanOrEqual(5);
    const endWidth = () => {
      let width = 0;
      for (let i = count - 12 * sides; i < count; i += sides) {
        width = Math.max(width, point(i).distanceTo(point(i + Math.floor(sides / 2))));
      }
      return width;
    };
    expect(endWidth()).toBeGreaterThan(0.04);
    field.drop(next);
    tick();
    expect(endWidth()).toBeGreaterThan(0.04);
    field.clear();
    field.spill(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
    tick();
    expect(endWidth()).toBeLessThan(0.036);
  });

  it('gives loose fragments a folded path and continuous surface coordinates', () => {
    const pieces = buildFlesh();
    const gut = pieces.get('viscera') as THREE.TubeGeometry;
    const { path } = gut.parameters;
    expect(path.getLength()).toBeGreaterThan(3 * path.getPoint(0).distanceTo(path.getPoint(1)));
    expect(gut.getAttribute('aFold').count).toBe(gut.getAttribute('position').count);
    for (const g of pieces.values()) g.dispose();
  });
});

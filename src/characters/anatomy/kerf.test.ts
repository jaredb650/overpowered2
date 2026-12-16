import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Uint8BufferAttribute, Vector3 as V } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it, vi } from 'vitest';
import { Part } from './build';
import { bladeSections, type Kerf } from './kerf';

function box(x = 0, size = 0.08, owner = 2) {
  const g = new BoxGeometry(size, 0.28, 0.08).translate(x, 0, 0);
  const n = g.attributes.position!.count * 4;
  g.setAttribute('skinIndex', new Uint8BufferAttribute(Array.from({ length: n }, (_, i) => i % 4 ? 0 : owner), 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n }, (_, i) => +(i % 4 === 0)), 4));
  g.setAttribute('aTint', new Uint8BufferAttribute(Array.from({ length: n }, (_, i) => i % 4 === 3 ? Part.bone : 170), 4));
  return g;
}

function fit(g: BufferGeometry, changes: Partial<Kerf> = {}) {
  const k = { centre: new V(0, 0, 0.065), half: new V(0.11, 0, 0), outward: new V(0, 0, 1),
    radius: 0.024, depth: 0.07, bone: 2, fracture: 1, ...changes };
  const p: V[] = [], angles: V[] = [], centres: V[] = [];
  let area = 0;
  const n = bladeSections(g, k, a => p.push(a.clone()) - 1, (i, j, l) => {
    const a = p[i]!, b = p[j]!, c = p[l]!;
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    area += face.length() / 2;
    angles.push(face.normalize());
    centres.push(a.clone().add(b).add(c).divideScalar(3));
  });
  expect(p.length).toBe(n * 3);
  expect(angles.length).toBe(n);
  return { n, area, p, angles, centres };
}

const width = 0.024 * (0.105 + 0.422);
describe('fitted rigid cut', () => {
  it('seals a shallow wedge back to the real exterior, with a floor at the actual cut depth', () => {
    const g = box();
    const rng = vi.spyOn(Math, 'random');
    try {
      const { p, area, angles, centres } = fit(g);
      expect(rng).not.toHaveBeenCalled();
      const side = Math.hypot(0.045, 0.045 * width * 0.42 / 0.07);
      expect(area).toBeCloseTo(2 * 0.08 * (side + width * 0.58), 8);
      expect(Math.min(...p.map(v => v.z))).toBeCloseTo(-0.005, 7);
      expect(Math.max(...p.map(v => v.z))).toBeCloseTo(0.04, 7);
      for (const [i, n] of angles.entries()) {
        if (n.z > 0.9) expect(centres[i]!.z).toBeCloseTo(-0.005, 7);
        else expect(n.y * centres[i]!.y).toBeLessThan(0);
      }
    } finally { rng.mockRestore(); }
  });

  it('keeps a through cut open and independent of travel order, normals and world pose', () => {
    const g = box(), depth = 0.15;
    const { area, angles } = fit(g, { depth });
    expect(area).toBeCloseTo(2 * 0.08 * Math.hypot(0.08, 0.08 * width * 0.42 / depth), 8);
    expect(angles.every(n => Math.abs(n.y) > 0.95)).toBe(true);
    const r = 1.71;
    const rotated = fit(g.rotateY(r), { depth, centre: new V(0, 0, 0.065).applyAxisAngle(new V(0, 1, 0), r),
      outward: new V(Math.sin(r), 0, Math.cos(r)).multiplyScalar(1.7),
      half: new V(-0.11, 0, 0.008).applyAxisAngle(new V(0, 1, 0), r) });
    expect(rotated.area).toBeCloseTo(area, 7);
  });

  it('cannot bridge a neighbouring shaft or cut a different owner', () => {
    const g = mergeGeometries([box(-0.03, 0.022), box(0, 0.012, 3), box(0.03, 0.022)]);
    const { p, centres, area } = fit(g);
    expect(area).toBeCloseTo(2 * fit(box(0, 0.022)).area, 8);
    expect(p.every(v => Math.abs(v.x) > 0.018)).toBe(true);
    expect(centres.every(v => Math.abs(v.x) > 0.018)).toBe(true);
    expect(fit(g, { bone: 1 }).n).toBe(0);
  });

  it('does not publish partial geometry for a broken contour, a glancing miss or an unsupported mesh', () => {
    const g = box();
    g.setIndex([...g.index!.array.slice(6)]);
    expect(fit(g).n).toBe(0);
    expect(fit(box(), { depth: 0.02 }).n).toBe(0);
    expect(fit(box(), { fracture: 0 }).n).toBe(0);
    expect(fit(box(), { half: new V(0, 0, 1) }).n).toBe(0);
    expect(fit(new BufferGeometry()).n).toBe(0);
  });
});

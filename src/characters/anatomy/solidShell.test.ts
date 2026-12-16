import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { DamageMemory } from './damageMemory';
import { EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { ALL_SECTORS, connectedLip, partSolids, SECTORS } from './solidDamage';
import { buildShell, fitSolid } from './solidShell';
import { SolidSkin } from './solidSkin';
import { volume6 } from './tetra';
import { WoundKind, WoundRegion, newWoundSpec } from './wounds';

const hit = { ...newWoundSpec(), cx: 0, cy: 0, nz: -1, regions: WoundRegion.trunk, radius: 0.016, depth: 0.06 };
function fixture() {
  const data = new Float32Array(4*EXTRA_DRAW);
  return { data, book: new SurfaceWoundBook(data, 4*EXTRA_WOUNDS, () => {}) };
}
const tri = (a: number, b: number, c: number) => [a,b,c].sort((i,j) => i-j).join(',');

function checkSurface(faces: Uint8Array | Uint16Array, n: number): void {
  const sides = new Set<number>();
  for (let k = 0; k < faces.length; k += 3) {
    for (let i = 0; i < 3; i++) {
      const a = faces[k+i], b = faces[k + (i+1) % 3];
      if (a === b || a >= n || b >= n || sides.has(n*a+b)) throw Error('repeated or invalid directed edge');
      sides.add(n*a+b);
    }
  }
  expect([...sides].every(edge => sides.has(n * (edge % n) + Math.floor(edge / n)))).toBe(true);
}

describe('local solid boundary', () => {
  it('keeps a side attachment around station zero but discards a floating island', () => {
    expect(connectedLip(1, (3 << 18) | 7 | 0x3c0)).toBe((3 << 18) | 7);
    expect(connectedLip(0, ALL_SECTORS)).toBe(0);
    const bridge = buildShell(1, 3, 0);
    expect(bridge.inner).toBe(3);
    expect(bridge.tets.length).toBe(3 * 24);
    expect(buildShell(1, 2, 0).inner).toBe(0);
  });

  it('draws every exposed tetrahedron face and no internal face, even after multiple cuts', () => {
    const shapes = [[ALL_SECTORS, ALL_SECTORS], [1, 0], [1,3], [0xaf8bf, 0x7b6d7], [0x55555, 0xfffff], [0xfffff, 0xaaaaa]];
    let seed = 211;
    const mask = () => (seed = Math.imul(seed, 1664525) + 1013904223) & ALL_SECTORS;
    for (let i = 0; i < 24; i++) shapes.push([mask(), mask()]);
    for (const [outer, inner] of shapes) {
      const { keys, faces, tets } = buildShell(outer, inner, 0);
      const exposed = new Set<string>();
      for (let i = 0; i < tets.length; i += 4) for (let k = 0; k < 4; k++) {
        const id = tri(tets[i+k], tets[i+(k+1)%4], tets[i+(k+2)%4]);
        if (!exposed.delete(id)) exposed.add(id);
      }
      for (let i = 0; i < faces.length; i += 3) {
        if (!exposed.delete(tri(faces[i], faces[i+1], faces[i+2]))) throw Error('buried face');
      }
      expect(exposed.size).toBe(0);
      checkSurface(faces, keys.length);
      const skin = new SolidSkin(keys.length, faces);
      checkSurface(skin.triangles, skin.size);
      const out = new Float32Array(skin.size * 3);
      skin.project(new Float32Array(keys.length * 3).fill(0.11), out);
      expect(out.every(v => Math.abs(v - 0.11) < 1e-6)).toBe(true);
    }
  });

  it('fits a consistently wound volume and stops at a missing or overlapped surface', () => {
    const c = new DamageMemory().strike(undefined, hit, true, 2, 0, 0, 0.031, 0.07);
    c.tear = 2;
    const m = { centre: new Vector3(), outward: new Vector3(0,0,1), radius: 0.04 };
    const roots = Array.from({ length: SECTORS }, (_, i) => i === 5 ? null :
      { bind: new Vector3(0.05,0,0).applyAxisAngle(m.outward, i * Math.PI/10) });
    const points: Vector3[] = [];
    const fit = fitSolid(m, c, roots, 0, p => p.y < -0.034 ? -0.1 : p.length() - m.radius,
      (_,p) => { points.push(p.clone()); }, () => {})!;
    expect(fit.outer & (3 << 4)).toBe(0);
    expect(fit.outer & (3 << 14)).toBe(0);
    expect(fit.outer & 1).toBe(1);
    expect(points).toHaveLength(fit.skin.size);
    expect(points.every(p => p.length() > 0.01)).toBe(true);
    const t = fit.tets;
    for (let i = 0; i < t.length; i += 4) {
      expect(volume6(fit.rest, t[i]*3, t[i+1]*3, t[i+2]*3, t[i+3]*3)).toBeLessThan(0);
    }
  });
});

describe('independent solid loss', () => {
  it('removes different sectors from opposite sides and never replaces them', () => {
    function play(sign: number) {
      const { data, book: b } = fixture();
      b.add(hit, true, 2, Family.heavy, 0);
      b.add({ ...hit, cx: 0.007*sign }, true, 2, Family.heavy, 0.06, new Vector3(0.7*sign,0,-0.71));
      return { book: b, data };
    }
    const { book: a, data } = play(-1), { book: b } = play(1);
    const before = a.cells[0].chips!;
    expect(before).toBeGreaterThan(0);
    expect(before).not.toBe(b.cells[0].chips);
    a.add(hit, true, 2, Family.heavy, 0.1);
    expect(a.cells[0].chips! & before).toBe(before);
    const saved = a.save();
    const { book: copy, data: restored } = fixture();
    restored.set(data);
    copy.load(saved);
    expect(copy.cells).toEqual(a.cells);
    expect(saved.damage!.byteLength).toBe(64);
  });

  it('intersects the finite stroke against both layers but respects depth and ownership', () => {
    const mem = new DamageMemory();
    const c = mem.strike(undefined, hit, true, 2, 0, 0, 0.03, 0.06);
    c.tear = 2;
    const sweep = { ...hit, kind: WoundKind.gash, radius: 0.006, hx: 0.058 };
    const cut = mem.strike(undefined, sweep, false, 2, 1, 3, 0.006, 0.06);
    expect(partSolids(mem.cells, { ...cut, bone: 1 }, sweep, true)).toBe(false);
    expect(partSolids(mem.cells, cut, { ...sweep, cz: 0.08 }, true)).toBe(false);
    expect(partSolids(mem.cells, cut, sweep, true)).toBe(true);
    expect(c.chips).toBeGreaterThan(0);
    expect(c.undercut).toBeGreaterThan(0);
    expect(c.undercut).toBeLessThan(ALL_SECTORS);
    expect(partSolids(mem.cells, cut, sweep, true)).toBe(false);
  });

  it('round trips the top bits, decodes an old save and separates mutable copies', () => {
    const mem = new DamageMemory();
    const c = mem.strike(undefined, hit, true, 2, 0, 7, 0.03, 0.06);
    const old = mem.save();
    c.chips = c.undercut = ALL_SECTORS;
    const copy = new DamageMemory(mem), saved = mem.save();
    expect(new DamageMemory(saved).cells).toEqual(mem.cells);
    expect(new DamageMemory(old).cells[0].chips).toBeUndefined();
    expect(saved.length).toBe(old.length);
    // The upper bits cannot turn a non-surface record into a skin hit.
    saved[8] -= 1;
    expect(new DamageMemory(saved).cells[0].surface).toBe(false);
    copy.cells[0].chips = 1;
    expect(mem.cells[0].chips).toBe(ALL_SECTORS);
  });
});

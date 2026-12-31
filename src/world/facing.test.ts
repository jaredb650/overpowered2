import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { Debris } from './debris';
import { Facing, FacingTuning, type FacingSpec } from './facing';

const wall: FacingSpec = { axis: 'z', sign: 1, at: 0, u0: 0, u1: 12, v0: 0, v1: 4, kind: 'plaster', backing: 'block', tint: [1, 1, 1], holes: [{ u0: 5, u1: 7, v0: 0, v1: 2.8 }] };
const p = (x: number, y: number) => new THREE.Vector3(x, y, 0.05);

function make(specs: FacingSpec[] = [wall], qualityLevel = 3) {
  const thrown = vi.fn();
  const ctx = { physics: { raycastInto: () => false }, render: { qualityLevel } } as unknown as Ctx;
  return { facing: new Facing(ctx, specs, { throw: thrown } as unknown as Debris), thrown };
}

describe('breakaway facing', () => {
  let f: ReturnType<typeof make>;
  beforeEach(() => { f = make(); });

  it('chips where the round lands and nowhere else', () => {
    expect(f.facing.hit(p(2, 1.5), 34)).toBeGreaterThan(0);
    expect(f.thrown).toHaveBeenCalled();
    expect(f.facing.bare(p(2, 1.5))).toBe('block');
    expect(f.facing.bare(p(2.6, 1.5))).toBeNull();
    expect(f.facing.stats.tiles).toBeLessThanOrEqual(4);
  });

  it('draws a face as it was before a round, then as it is, and never changes the cells', () => {
    const data = () => [...(f.facing as unknown as { data: Uint8Array }).data];
    f.facing.hit(p(2, 1.5), 12);
    const before = data();
    const wear: number[] = f.facing.noting = [];
    // Across the line between two tiles, where neighbours carry each other's cells.
    f.facing.hit(p(2.4, 1.2), 90);
    f.facing.noting = null;
    const after = data();
    f.facing.show(wear, true);
    const shown = data(), off = after.map((v, i) => (i % 4 === 2 && v === 255 ? i : -1)).filter(i => i >= 0);
    expect(off.length).toBeGreaterThan(0);
    expect(off.every(i => shown[i] !== 255)).toBe(true);
    // Everything the first round left is as it left it.
    before.forEach((v, i) => { if (i % 4 === 2 && v) expect(shown[i]).toBe(v); });
    expect(f.facing.bare(p(2.4, 1.2))).toBe('block');
    f.facing.show(wear, false);
    expect(data()).toEqual(after);
  });

  it('adds up: rounds too weak alone open a hole together', () => {
    let hits = 0, off = 0;
    while (!off && hits < 20) { off = f.facing.hit(p(3, 1), 8); hits++; }
    expect(hits).toBeGreaterThan(1);
    expect(off).toBeGreaterThan(0);
  });

  it('a heavy round takes out more than a light one', () => {
    const light = f.facing.hit(p(2, 1.5), 30), heavy = f.facing.hit(p(9, 1.5), 180);
    expect(heavy).toBeGreaterThan(light * 2);
  });

  it('says what a round meets: the finish, what is under it once that is off, nothing in a doorway', () => {
    expect(f.facing.finish(p(2, 1.5))).toBe('plaster');
    f.facing.hit(p(2, 1.5), 200);
    expect(f.facing.finish(p(2, 1.5))).toBe('concrete');
    expect(f.facing.finish(p(6, 1))).toBeNull();
    expect(make([{ ...wall, kind: 'stone' }]).facing.finish(p(2, 1.5))).toBe('stone');
  });

  it('a pistol chips it, a rifle bites, a .50 takes out a chunk', () => {
    const wide = make([{ ...wall, kind: 'stone', holes: [] }]).facing;
    const five = (y: number, dmg: number) => { let n = 0; for (let i = 0; i < 5; i++) n += wide.hit(p(1 + i * 2, y), dmg); return n / 5; };
    const pistol = five(0.8, 22), rifle = five(2, 40), fifty = five(3.2, 180);
    expect(pistol).toBeLessThan(3);
    expect(rifle).toBeGreaterThan(pistol);
    expect(fifty).toBeGreaterThan(rifle * 3);
  });

  it('leaves doorways and other planes alone', () => {
    expect(f.facing.hit(p(6, 1), 500)).toBe(0);
    expect(f.facing.hit(new THREE.Vector3(2, 1.5, 0.6), 500)).toBe(0);
    f.facing.hit(p(4.95, 1), 500);
    expect(f.facing.bare(p(5.2, 1))).toBeNull();
  });

  it('a blast strips the faces that look at it, out to its reach', () => {
    const back: FacingSpec = { ...wall, sign: -1, at: -0.3 };
    const g = make([wall, back]).facing;
    g.blast(new THREE.Vector3(2, 1.5, 0.5), 6, 160);
    expect(g.bare(p(2, 1.5))).toBe('block');
    expect(g.bare(new THREE.Vector3(2, 1.5, -0.32))).toBeNull();
    expect(g.bare(p(11.5, 1.5))).toBeNull();
  });

  it('holds its cap, healing the tile hit longest ago, and scales it down on Low', () => {
    const long = make([{ ...wall, holes: [], u1: 300 }], 0).facing;
    for (let i = 0; i < 200; i++) long.hit(p(0.6 + i * 1.2, 0.6), 200);
    expect(long.stats.tiles).toBe(FacingTuning.tiles[0]);
    expect(long.bare(p(0.6, 0.6))).toBeNull();
    expect(long.bare(p(0.6 + 199 * 1.2, 0.6))).toBe('block');
  });

  it('a ceiling panel that has lost enough falls or hangs, alone', () => {
    const roof: FacingSpec = { axis: 'y', sign: -1, at: 4, u0: 0, u1: 12, v0: 0, v1: 6, kind: 'ceiling', backing: 'void', tint: [1, 1, 1], panels: 2 };
    const at = (x: number, z: number) => new THREE.Vector3(x, 3.98, z), thrown = vi.fn(), hung = vi.fn();
    const ctx = { physics: { raycastInto: () => false }, render: { qualityLevel: 3 } } as unknown as Ctx;
    const g = new Facing(ctx, [roof], { throw: thrown, hang: hung } as unknown as Debris);
    g.hit(at(1.8, 0.3), 30);
    expect(g.bare(at(2.3, 0.1))).toBeNull();
    for (let i = 0; i < 3; i++) g.hit(at(1.5 + i * 0.2, 0.3), 60);
    // All of the 1.2 by 0.6 m panel, and none of the next one.
    for (const [x, z] of [[1.25, 0.05], [2.35, 0.05], [2.35, 0.5]] as const) expect(g.bare(at(x, z))).toBe('void');
    expect(g.bare(at(1.8, 1))).toBeNull();
    expect(g.bare(at(2.6, 0.3))).toBeNull();
    // Over the whole ceiling some of them hang.
    for (let x = 0.6; x < 12; x += 1.2) for (let z = 0.3; z < 6; z += 0.6) g.hit(at(x, z), 200);
    expect(hung.mock.calls.length).toBeGreaterThan(20);
    expect(hung.mock.calls.length).toBeLessThan(80);
  });

  it('goes with its wall and comes back on reset', () => {
    f.facing.hit(p(2, 1.5), 200);
    f.facing.drop(new THREE.Box3(new THREE.Vector3(1, 1, -0.3), new THREE.Vector3(3, 2, 0)));
    expect(f.facing.bare(p(2, 1.5))).toBeNull();
    // A blast after the wall has gone chips nothing there, on a tile already drawn or on a new one, and still reaches the rest.
    f.facing.reset();
    f.facing.drop(new THREE.Box3(new THREE.Vector3(1, 1, -0.3), new THREE.Vector3(3, 2, 0)));
    f.facing.hit(p(2, 1.5), 200);
    expect(f.facing.bare(p(2, 1.5))).toBeNull();
    expect(f.facing.hit(p(8, 1.5), 200)).toBeGreaterThan(0);
    f.facing.reset();
    expect(f.facing.stats.tiles).toBe(0);
    expect(f.facing.root.visible).toBe(false);
    expect(f.facing.hit(p(2, 1.5), 200)).toBeGreaterThan(0);
  });

  it('leaves no row of cells where two fallen pieces of wall meet', () => {
    const box = (v0: number, v1: number) => new THREE.Box3(new THREE.Vector3(1, v0, -0.3), new THREE.Vector3(3, v1, 0));
    for (let x = 1.2; x < 3; x += 0.2) for (let y = 0.6; y < 1.5; y += 0.2) f.facing.hit(p(x, y), 200);
    // A cell's middle is at 1 m, which is neither above the lower piece nor below the upper one.
    expect(f.facing.bare(p(2, 1))).not.toBeNull();
    f.facing.drop(box(0, 1));
    f.facing.drop(box(1, 2));
    for (let x = 1.1; x < 2.95; x += 0.05) for (let y = 0.5; y < 1.9; y += 0.04) expect(f.facing.bare(p(x, y)), `${x} ${y}`).toBeNull();
  });

  it('a second game ends with the same holes, and a late one with exactly the host\'s', () => {
    const guest = make().facing;
    f.facing.tracking = true;
    f.facing.hit(p(2, 1.5), 90);
    f.facing.hit(p(9, 3), 90);
    guest.hit(p(11, 1), 90);
    const rows = f.facing.drain(64);
    expect(rows.length).toBeGreaterThan(1);
    expect(f.facing.drain(64)).toEqual([]);
    guest.adopt(JSON.parse(JSON.stringify(rows)), false);
    expect(guest.bare(p(2, 1.5))).toBe('block');
    expect(guest.bare(p(11, 1))).toBe('block');
    guest.adopt(f.facing.state(), true);
    expect(guest.bare(p(11, 1))).toBeNull();
    expect(guest.state().sort()).toEqual(f.facing.state().sort());
    guest.adopt([[1e9, 'x'], [-4, '0'.repeat(57)]], false);
  });
});

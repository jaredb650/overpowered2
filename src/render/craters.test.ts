import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx, RayHit } from '../core/contracts';
import { blastMark, craterGlow, craterSet, craterTier, craterWidth } from '../fx/recipes/craters';
import { CRATER_ATLAS } from './craterAtlas';
import { CRATER_CAPACITY, CRATER_CELLS, CRATER_FADE, CRATER_TIERS, CraterPool, fadeRoom } from './craters';
import { Decals } from './Decals';
import type { MaterialPatcher } from './materials/patch';
import type { BakedSet } from './materials/TextureBaker';
import { QUALITY } from './quality';

const T = (name: string) => CRATER_TIERS.indexOf(name as never);

describe('which mark a blast leaves', () => {
  it('maps every explosion source to the tier the design asks for', () => {
    // Hand grenade (4), launched grenade (5.5), rocket (8), satchel (10.5), 105 (AC-130 12, shoulder 13.5),
    // airstrike finale (20), AC-130 bomb (28), nuke (60).
    expect(craterTier('grenade', 4)).toBe('grenade');
    expect(craterTier('grenade', 5.5)).toBe('grenade');
    expect(craterTier('rocket', 8)).toBe('rocket');
    expect(craterTier('rocket', 10.5)).toBe('rocket');
    expect(craterTier('howitzer', 12)).toBe('shell');
    expect(craterTier('howitzer', 13.5)).toBe('shell');
    expect(craterTier('howitzer', 6)).toBe('shell');
    expect(craterTier('hellfire', 20)).toBe('bomb');
    expect(craterTier('finisher', 28)).toBe('bomb');
    expect(craterTier('thermobaric', 9)).toBe('bomb');
    expect(craterTier('nuke', 60)).toBe('huge');
    expect(craterTier('nuke', 5)).toBe('huge');
    expect(craterTier('finisher', 45)).toBe('huge');
    // Barrels (7) and fuel tanks (13), enemy blasts by radius.
    expect(craterTier('barrel', 7)).toBe('rocket');
    expect(craterTier('barrel', 13)).toBe('shell');
    expect(craterTier('enemy', 4.5)).toBe('grenade');
    // Thermobaric rockets burn wide and dig shallow: a rocket's mark, wider.
    expect(craterTier('thermoRocket', 13)).toBe('rocket');
    expect(craterWidth('rocket', 13, 'thermoRocket')).toBeGreaterThan(craterWidth('rocket', 13));
    // Plasma scorches; it never digs a bomb crater.
    expect(craterTier('plasma', 30)).toBe('shell');
    // No crater: acid, and blasts too small for one (a hellfire round keeps its small scorch).
    expect(craterTier('acid', 8)).toBeNull();
    expect(craterTier('hellfireBullet', 2)).toBeNull();
    expect(craterTier('rocket', Number.NaN)).toBeNull();
  });

  it('sizes marks near the design widths and grows them with the blast', () => {
    expect(craterWidth('grenade', 5)).toBeCloseTo(2.2);
    expect(craterWidth('rocket', 8)).toBeCloseTo(4);
    expect(craterWidth('shell', 12.5)).toBeCloseTo(7);
    expect(craterWidth('bomb', 28)).toBeCloseTo(12);
    expect(craterWidth('huge', 60)).toBeCloseTo(36);
    expect(craterWidth('rocket', 10)).toBeGreaterThan(craterWidth('rocket', 8));
    // Never far from the tier's own width, whatever the radius.
    expect(craterWidth('rocket', 1000)).toBeLessThanOrEqual(4 * 1.3 + 1e-9);
    expect(craterWidth('rocket', 0.1)).toBeGreaterThanOrEqual(4 * 0.75 - 1e-9);
  });

  it('glows only on big or burning marks', () => {
    expect(craterGlow('grenade', 'grenade')).toBe(0);
    expect(craterGlow('rocket', 'rocket')).toBe(0);
    expect(craterGlow('rocket', 'thermoRocket')).toBeGreaterThan(0);
    expect(craterGlow('shell', 'howitzer')).toBe(1);
    expect(craterGlow('huge', 'nuke')).toBe(1);
  });

  it('picks the picture set from the surface and which way it faces', () => {
    expect(craterSet('dirt', 1)).toBe('dirt');
    expect(craterSet('concrete', 1)).toBe('concrete');
    expect(craterSet('metal', 1)).toBe('metal');
    expect(craterSet('grate', 0.9)).toBe('metal');
    expect(craterSet('glass', 1)).toBe('concrete');
    expect(craterSet('concrete', 0)).toBe('wall');
    expect(craterSet('dirt', 0.2)).toBe('wall');
    expect(craterSet('concrete', -1)).toBe('wall');
    expect(craterSet('metal', 0)).toBe('metal');
  });

  it('has two pictures of every tier on every floor, and walls of their own', () => {
    for (const set of ['concrete', 'dirt', 'metal'] as const) {
      for (const tier of CRATER_TIERS) {
        const cells = CRATER_CELLS[set][tier];
        expect(cells.length, `${tier}-${set}`).toBe(2);
        for (const c of cells) expect(CRATER_ATLAS.names[c]).toBe(`${tier}-${set}-${CRATER_ATLAS.names[c]!.slice(-1)}`);
      }
    }
    expect(CRATER_CELLS.wall.rocket.length).toBe(4);
    // Every rect lies on the atlas and no two overlap.
    const px = CRATER_ATLAS.rects.map(([u, v, w, h]) => [u * CRATER_ATLAS.width, v * CRATER_ATLAS.height, w * CRATER_ATLAS.width, h * CRATER_ATLAS.height]);
    for (const [x, y, w, h] of px) {
      expect(x).toBeGreaterThanOrEqual(-0.01);
      expect(y).toBeGreaterThanOrEqual(-0.01);
      expect(x + w).toBeLessThanOrEqual(CRATER_ATLAS.width + 0.01);
      expect(y + h).toBeLessThanOrEqual(CRATER_ATLAS.height + 0.01);
    }
    for (let i = 0; i < px.length; i++) {
      for (let j = i + 1; j < px.length; j++) {
        const [ax, ay, aw, ah] = px[i]!;
        const [bx, by, bw, bh] = px[j]!;
        const overlap = ax < bx + bw - 0.01 && bx < ax + aw - 0.01 && ay < by + bh - 0.01 && by < ay + ah - 0.01;
        expect(overlap, `${CRATER_ATLAS.names[i]} / ${CRATER_ATLAS.names[j]}`).toBe(false);
      }
    }
  });
});

describe('the crater pool', () => {
  const place = (p: CraterPool, now: number, x: number, tier = 'rocket', size = 4) => p.place(now, x, 0, 0, 0, 1, 0, size, T(tier));

  it('caps marks per quality and keeps room for the oldest to fade', () => {
    expect(QUALITY.map(q => q.craters)).toEqual([32, 64, 96, 128]);
    expect(Math.max(...QUALITY.map(q => q.craters))).toBeLessThanOrEqual(CRATER_CAPACITY);
    for (const q of QUALITY) {
      const p = new CraterPool(CRATER_CAPACITY, q.craters);
      // Far apart, a second apart: no refreshes.
      for (let i = 0; i < q.craters * 3; i++) place(p, i, i * 100, 'shell', 7);
      expect(p.staying).toBe(q.craters - fadeRoom(q.craters));
      expect(p.staying + p.fading).toBeLessThanOrEqual(q.craters);
      expect(p.high).toBeLessThanOrEqual(q.craters);
    }
  });

  it('fades the oldest first, and frees its slot when the fade is over', () => {
    const p = new CraterPool(16, 16);
    const room = fadeRoom(16);
    for (let i = 0; i < 16 - room; i++) place(p, i, i * 100);
    expect(p.fading).toBe(0);
    // One more: the oldest (laid at t = 0, in slot 0) starts to fade, and nothing is gone yet.
    place(p, 20, 5000);
    expect(p.fading).toBe(1);
    expect(p.dieAt[0]).toBe(20);
    expect(p.tier[0]).toBe(T('rocket'));
    const out = new Int32Array(16);
    expect(p.sweep(20 + CRATER_FADE * 0.5, out)).toBe(0);
    expect(p.sweep(20 + CRATER_FADE, out)).toBe(1);
    expect(out[0]).toBe(0);
    expect(p.tier[0]).toBe(-1);
  });

  it('skips small marks while every slot is still fading, but never a big one', () => {
    const p = new CraterPool(16, 16);
    // Enough at the same moment that the fade room fills.
    for (let i = 0; i < 16; i++) place(p, 1, i * 100);
    expect(p.staying + p.fading).toBe(16);
    expect(place(p, 1.1, 9000, 'grenade', 2)).toBe(-1);
    expect(place(p, 1.1, 9100, 'rocket', 4)).toBe(-1);
    expect(p.skipped).toBe(2);
    const big = place(p, 1.1, 9200, 'bomb', 12);
    expect(big).toBeGreaterThanOrEqual(0);
    expect(p.x[big]).toBe(9200);
    // Once a fade is over a small mark fits again.
    expect(place(p, 1 + CRATER_FADE + 0.01, 9300, 'grenade', 2)).toBeGreaterThanOrEqual(0);
  });

  it('refreshes a mark hit again in the same place instead of stacking', () => {
    const p = new CraterPool(32, 32);
    const a = place(p, 0, 0, 'rocket', 4);
    const b = p.place(5, 0.8, 0.05, -0.5, 0, 1, 0, 4, T('rocket'));
    expect(b).toBe(a);
    expect(p.refreshed).toBe(true);
    expect(p.upgraded).toBe(false);
    expect(p.born[a]).toBe(5);
    expect(p.staying).toBe(1);
    // A bigger blast on the same spot grows it.
    expect(place(p, 6, 0.5, 'shell', 7)).toBe(a);
    expect(p.upgraded).toBe(true);
    expect(p.tier[a]).toBe(T('shell'));
    expect(p.size[a]).toBe(7);
    // A smaller one does not shrink it.
    place(p, 7, 0, 'grenade', 2);
    expect(p.tier[a]).toBe(T('shell'));
    expect(p.size[a]).toBe(7);
    // Far enough off, or on another face (a wall beside it), is a mark of its own.
    expect(place(p, 8, 5, 'rocket', 4)).not.toBe(a);
    expect(p.place(9, 0, 0.5, 0, 1, 0, 0, 4, T('rocket'))).not.toBe(a);
    // A floor above is another face too.
    expect(p.place(10, 0, 3, 0, 0, 1, 0, 4, T('rocket'))).not.toBe(a);
    expect(p.staying).toBe(4);
  });

  it('drops what lies past a lowered limit and clears to nothing', () => {
    const p = new CraterPool(128, 128);
    for (let i = 0; i < 100; i++) place(p, i, i * 100);
    p.setLimit(32, 200);
    expect(p.high).toBeLessThanOrEqual(32);
    expect(p.staying).toBeLessThanOrEqual(32 - fadeRoom(32));
    p.clear();
    expect(p.high).toBe(0);
    expect(p.staying + p.fading).toBe(0);
  });
});

describe('craters in the decal buffer', () => {
  const patcher = { apply: (m: THREE.MeshStandardMaterial) => m } as unknown as MaterialPatcher;
  const atlas = { albedo: null, surface: null } as unknown as BakedSet;
  const up = new THREE.Vector3(0, 1, 0);
  const cam = new THREE.PerspectiveCamera();
  const depth = null as unknown as THREE.Texture;

  it('packs depth into the crater flags, with shallower metal dents and flat wall soot', () => {
    const d = new Decals(patcher, atlas);
    const flags = d.mesh.geometry.getAttribute('aDecal');
    const depths = (['wall', 'metal', 'concrete', 'dirt'] as const).map((set, i) => {
      d.crater(new THREE.Vector3(i * 10, 0, 0), up, 'shell', set, 7, 1);
      const z = flags.getZ(d.base('crater') + i);
      expect(Math.floor(z) % 8).toBe(6);
      return z % 1;
    });
    expect(depths[0]).toBe(0);
    expect(depths[1]).toBeGreaterThan(0);
    expect(depths[2]).toBeGreaterThan(depths[1]!);
    expect(depths[3]).toBeGreaterThan(depths[2]!);
  });

  it('keeps burns flat until an impact digs a hole, then preserves it on refresh', () => {
    const d = new Decals(patcher, atlas);
    const ctx = {
      render: { decals: d },
      physics: {
        raycastInto(origin: THREE.Vector3, _dir: THREE.Vector3, _max: number, _mask: number, hit: RayHit) {
          hit.point.set(0, 0, 0);
          hit.normal.copy(up);
          hit.distance = origin.y;
          hit.surface = 'concrete';
          return true;
        },
      },
    } as unknown as Ctx;
    const at = new THREE.Vector3();
    const relief = () => d.mesh.geometry.getAttribute('aDecal').getZ(d.base('crater')) % 1;
    for (const kind of ['plasma', 'plasmaBurst', 'thermoRocket'] as const) {
      blastMark(ctx, at, 8, kind);
      expect(relief()).toBe(0);
    }
    blastMark(ctx, at, 8, 'rocket');
    const dug = relief();
    expect(dug).toBeGreaterThan(0);
    blastMark(ctx, at, 13, 'thermoRocket');
    expect(relief()).toBeCloseTo(dug);
    expect(d.live('crater')).toBe(1);
  });

  it('writes marks into the crater ring, fades them out and empties their slots', () => {
    const d = new Decals(patcher, atlas);
    d.setCraterLimit(16);
    const base = d.base('crater');
    // Two seconds apart: never more fading at once than the room kept for it, so none is skipped.
    for (let i = 0; i < 20; i++) {
      d.update(i * 2, depth, cam);
      expect(d.crater(new THREE.Vector3(i * 50, 0, 0), up, 'rocket', 'concrete', 4)).toBe(true);
    }
    const last = 38;
    d.update(last, depth, cam);
    expect(d.live('crater')).toBeLessThanOrEqual(16);
    const m = d.mesh.instanceMatrix.array as Float32Array;
    const data = (d.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute).array as Float32Array;
    // The newest stays, with a picture of its own tier and set; the oldest is fading.
    const fading: number[] = [];
    for (let i = 0; i < d.craters.high; i++) if (d.craters.dieAt[i]! >= 0) fading.push(i);
    expect(fading.length).toBeGreaterThan(0);
    for (const i of fading) expect(data[(base + i) * 4 + 3]).toBeGreaterThanOrEqual(0);
    let kept = 0;
    for (let i = 0; i < d.craters.high; i++) if (d.craters.born[i]! > d.craters.born[kept]!) kept = i;
    expect(CRATER_CELLS.concrete.rocket).toContain(Math.floor(data[(base + kept) * 4]!));
    expect(Math.floor(data[(base + kept) * 4 + 2]!) % 8).toBe(6);
    // Past the fade every faded slot is zero and drawn as nothing.
    d.update(last + CRATER_FADE + 0.1, depth, cam);
    for (const i of fading) expect(m[(base + i) * 16 + 15]).toBe(0);
    d.clear();
    d.update(10, depth, cam);
    expect(d.live('crater')).toBe(0);
  });

  it('never allocates: the same arrays before and after a storm of blasts', () => {
    const d = new Decals(patcher, atlas);
    const m = d.mesh.instanceMatrix.array;
    for (let i = 0; i < 2000; i++) d.crater(new THREE.Vector3((i % 300) * 9, 0, 0), up, 'shell', 'dirt', 7, 1);
    d.update(2, depth, cam);
    expect(d.mesh.instanceMatrix.array).toBe(m);
    expect(d.craters.high).toBeLessThanOrEqual(CRATER_CAPACITY);
  });
});

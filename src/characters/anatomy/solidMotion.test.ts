import { BufferAttribute, Matrix3, Quaternion, Vector3 as V } from 'three';
import { describe, expect, it } from 'vitest';
import { DamageMemory } from './damageMemory';
import { SECTORS } from './solidDamage';
import { SolidMotion } from './solidMotion';
import { fitSolid } from './solidShell';
import { volume6 } from './tetra';
import { newWoundSpec, WoundRegion } from './wounds';

const down = new V(0,-1,0), up = new V(0,0,1), identity = new Quaternion(), zero = new V();
const spin = new Matrix3().multiplyScalar(0);
function rim(radius = 0.04, old?: SolidMotion, lose = 0) {
  const cell = new DamageMemory().strike(undefined, { ...newWoundSpec(), nz: -1, radius, depth: 0.07,
    regions: WoundRegion.trunk }, true, 2, 1, 0, radius, 0.07);
  cell.tear = 1;
  cell.undercut = 0xc01 | lose;
  cell.chips = 0x10c38 | lose;
  const opening = { radius, centre: new V(), outward: up };
  const roots = Array.from({ length: SECTORS }, (_, i) =>
    ({ bind: new V(radius+0.01, 0, 0).applyAxisAngle(up, i*Math.PI/10) }));
  const fit = fitSolid(opening, cell, roots, 1, p => p.length() - radius, () => {}, () => {})!;
  return new SolidMotion(fit, cell, [], old);
}
function frame(m: SolidMotion, hz: number, strike: boolean, change = zero, dry = 0) {
  m.begin(up, identity, change, spin, down, false, strike, 1/hz, dry);
  if (m.active) for (let i = 0; i < 120/hz; i++) m.step(1/120, dry);
}
function error(a: Float32Array, b: Float32Array) {
  return Math.max(...a.map((x,i) => Math.abs(x-b[i])));
}

describe('active patches', () => {
  it('compresses, recoils and keeps the root still at equal times across 30, 60 and 120 Hz', () => {
    const a = rim(), b = rim(), c = rim(), samples: number[] = [];
    for (let i = 0; i < 60; i++) {
      frame(a, 120, i === 0);
      if (!(i%2)) frame(b, 60, i === 0);
      if (!(i%4)) frame(c, 30, i === 0);
      if (i%4 === 3) {
        expect(error(a.p,b.p)).toBeLessThan(1e-6);
        expect(error(a.p,c.p)).toBeLessThan(1e-6);
      }
      samples.push(a.p.reduce((n,x,k) => n + (k%3 === 2 ? x - a.fit.rest[k] : 0),0));
    }
    expect(samples[0]).toBeLessThan(-0.01);
    expect(Math.max(...samples)).toBeGreaterThan(0.002);
    expect(a.set.some(Boolean)).toBe(true);
    for (let i = 0; i < a.mass.length; i++) if (!a.mass[i]) {
      expect(a.p.slice(i*3,i*3+3)).toEqual(a.fit.rest.slice(i*3,i*3+3));
    }
    for (let i = 0; i < 80; i++) frame(a, 120, false);
    expect(a.active).toBe(false);
    frame(a, 120, true);
    expect(a.active).toBe(true);
  });

  it('keeps motion on the surviving material keys across an interrupted refit', () => {
    const a = rim();
    frame(a, 120, true);
    const b = rim(0.047,a,0x3000);
    expect(b.fit.keys.length).toBeLessThan(a.fit.keys.length);
    for (let i = 0; i < b.mass.length; i++) {
      const j = a.fit.keys.indexOf(b.fit.keys[i]);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(b.v.slice(3*i,3*i+3)).toEqual(a.v.slice(3*j,3*j+3));
      expect(b.p[3*i]-b.fit.rest[3*i]).toBeCloseTo(a.p[3*j]-a.fit.rest[3*j],6);
    }
    frame(b, 120, true);
    expect(error(b.p,b.fit.rest)).toBeGreaterThan(0.003);
  });

  it('packs a live handoff, drops speed at rest and rejects a different fracture layout', () => {
    const a = rim(), b = rim(), c = rim(), d = rim(0.04, undefined, 0x40);
    frame(a, 60, true);
    const live = a.capture(true), asleep = a.capture(false);
    expect(live.points.byteLength).toBeLessThanOrEqual(1440);
    expect(asleep.points.byteLength).toBeLessThanOrEqual(960);
    expect(b.restore(live,true)).toBe(true);
    expect(c.restore(asleep,false)).toBe(true);
    expect(d.restore(live,true)).toBe(false);
    expect(d.restore(asleep,false)).toBe(false);
    expect(c.restore(live,false)).toBe(false);
    expect(error(a.p,b.p)).toBeLessThan(0.000006);
    expect(error(a.v,b.v)).toBeLessThan(0.000051);
    expect(c.p).toEqual(b.p);
    expect(c.set).toEqual(b.set);
    expect(c.v.some(Boolean)).toBe(false);
    const saved = live.points.slice();
    frame(b,60,false);
    expect(live.points).toEqual(saved);
    expect(error(a.p,b.p)).toBeGreaterThan(0.001);
  });

  it('survives abrupt motion, leaves surrounding geometry alone and updates the normals', () => {
    for (const r of [0.013,0.03,0.06]) {
      const a = rim(r);
      const p = new BufferAttribute(new Float32Array((a.fit.skin.size+2)*3).fill(7),3);
      const n = p.clone();
      for (let i = 0; i < 160; i++) {
        frame(a, 60, i%6 === 0, new V(0.56, i%2 ? 0.5 : -0.7, Math.sin(i)*1.8));
        expect(error(a.p,a.fit.rest)).toBeLessThan(0.02301);
        expect(a.v.every(Number.isFinite)).toBe(true);
      }
      a.write(p,n);
      expect(p.array.every(Number.isFinite)).toBe(true);
      expect(n.array.every(Number.isFinite)).toBe(true);
      expect(p.getX(0)).toBe(7);
      expect(p.getX(p.count-1)).toBe(7);
      expect(n.getX(0)).toBe(7);
      expect(n.getX(p.count-1)).toBe(7);
      expect(new V().fromBufferAttribute(n,12).length()).toBeCloseTo(1,5);
    }
  });

  it('keeps the orientation of the solid through a direct loading cycle', () => {
    const values = [];
    for (const r of [0.013,0.03,0.06]) {
      const a = rim(r);
      const t = a.fit.tets;
      let worst = 1, flipped = 0;
      for (let i = 0; i < 45; i++) {
        frame(a,120,i === 0);
        for (let k = 0; k < t.length; k += 4) {
          const measure = (p: Float32Array) => volume6(p,t[k]*3,t[k+1]*3,t[k+2]*3,t[k+3]*3);
          const ratio = measure(a.p)/measure(a.fit.rest);
          worst = Math.min(worst,ratio);
          if (ratio <= 0) flipped++;
        }
      }
      values.push([r, worst, flipped]);
    }
    expect(values.map(v => v[2]), JSON.stringify(values)).toEqual([0,0,0]);
  });
});

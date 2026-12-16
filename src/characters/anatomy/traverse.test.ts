import { Vector3 as V } from 'three';
import { describe, expect, it } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_IDENTITY, EXTRA_WOUNDS } from './glsl';
import { charge, release, SWEEP_MARK } from './traverse';
import type { VolumeState } from './volumeField';
import { BODY_Y, VolumeShape } from './volumeShape';
import { newWoundSpec, WoundKind, WoundRegion } from './wounds';

const shape = new VolumeShape(0, 0, 0.6, 1, Array.from({ length: BODY_Y }, () =>
  ({ rx: 0.2, rz: 0.15, x: 0, z: 0, bone: B.chest })));
const w = { ...newWoundSpec(), kind: WoundKind.gash, cy: 0.25, cz: 0.14, nz: -1, hx: 0.18,
  radius: 0.021, depth: 0.11, regions: WoundRegion.trunk };

function setup() {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {}, { volumes: [shape] });
  const cut = (sign = 1, now = 0, draw = true, close = true) =>
    book.add({ ...w, hx: sign * w.hx }, false, B.chest, Family.edge, now, undefined, close, draw);
  const stamp = (slot: number) => data[(EXTRA_IDENTITY + slot) * 4 + 2]!;
  const motion = (now: number) => book.save(now).bulk?.find(m => m.region === 0);
  return { book, data, cut, stamp, motion };
}

describe('compression before the release of a fresh cut', () => {
  it('pushes now and reverses the moving end of the line with its direction', () => {
    const sample = [1, -1].map(sign => {
      const f = setup();
      f.cut(sign);
      const { u, release } = f.motion(0)!;
      expect(u.some((v, i) => i % 4 === 2 && v < 0)).toBe(true);
      expect(f.stamp(0)).toBe(Family.edge + SWEEP_MARK);
      let lo = -1, hi = -1;
      for (let n = 3; n < u.length; n += 4) {
        if (!release![n]) continue;
        if (lo < 0 || release![n] < release![lo]) lo = n;
        if (hi < 0 || release![n] > release![hi]) hi = n;
      }
      expect(release![hi]).toBeGreaterThan(release![lo]);
      return Math.sign(shape.positions[3 * (hi >> 2)] - shape.positions[3 * (lo >> 2)]);
    });
    expect(sample).toEqual([1, -1]);
  });

  it('keeps the original immediate path for untagged, disabled, remote and retraced strokes', () => {
    const old = Gore6.traverse;
    try {
      for (const mode of ['plain', 'disabled', 'far', 'return']) {
        const f = setup();
        Gore6.traverse = mode !== 'disabled';
        if (mode === 'return') { f.cut(-1); f.book.stepTissue(0.1); }
        f.cut(1, 0.1, mode !== 'plain', mode !== 'far');
        const tag = f.stamp(f.book.count - 1);
        expect(Math.floor(tag)).toBe(Family.edge);
        expect((tag * 2048) & 128).toBe(0);
        expect(f.motion(0.1)?.release).toBeUndefined();
      }
    } finally { Gore6.traverse = old; }
  });

  it('preserves a pending release through save, reload and 30/60/120 Hz stepping', () => {
    const f = setup();
    f.cut();
    f.book.stepTissue(1 / 120);
    const start = f.book.save(1 / 120);
    const frozen = start.bulk![0].release!.slice();
    const runs = [30, 60, 120].map(rate => {
      const a = setup();
      a.book.load(start, 1 / 120);
      for (let i = 1; i <= rate / 10; i++) a.book.stepTissue(1 / 120 + i / rate);
      expect(a.motion(0.1 + 1 / 120)!.release).toBeUndefined();
      return a.book.save(0.1 + 1 / 120);
    });
    expect(runs[0].bulk).toEqual(runs[2].bulk);
    expect(runs[1].bulk).toEqual(runs[2].bulk);
    expect(start.bulk![0].release).toEqual(frozen);
    expect(f.motion(1 / 120)!.release).toEqual(frozen);
  });

  it('does not carry the delayed impulse across character reuse', () => {
    const f = setup();
    f.cut();
    expect(f.motion(0)!.charged).toBe(true);
    f.book.clear();
    f.cut(-1, 0.008, false);
    expect(f.motion(0.008)!.release).toBeUndefined();
    expect(f.stamp(0)).toBe(Family.edge);
  });

  it('keeps both loads at the earlier release and drops unsupported nodes', () => {
    const m: VolumeState = { region: 0, born: 0, clock: 0, hot: true, u: new Float32Array(8), v: new Float32Array(8) };
    m.u[3] = m.u[7] = 1;
    const x = new V(1, 0, 0);
    charge(m, 0, 0.18, 0.18, x, 0.005);
    charge(m, 0, -0.18, 0.18, x, -0.002);
    charge(m, 4, 0.18, 0.18, x, 0.002);
    m.u[7] = 0;
    release(m, 1);
    expect(m.v[0]).toBeCloseTo(0.003, 8);
    expect(m.v[4]).toBe(0);
    expect(m.charged).toBe(false);
    expect(m.release!.some(Boolean)).toBe(false);
  });
});

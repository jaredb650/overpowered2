import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { pressMounted } from './mountedPressure';
import { CUBE, projectVolume, volume6 } from './tetra';
import { BODY_Y, VolumeShape } from './volumeShape';

describe('signed tissue volume', () => {
  it('tiles each fitted cube once and respects either orientation', () => {
    const p = new Float64Array(24);
    for (let i = 0; i < 8; i++) p.set([i&1, (i>>1)&1, i>>2], i*3);
    let total = 0;
    for (let i = 0; i < 24; i += 4) {
      const a = CUBE[i]*3, b = CUBE[i+1]*3, c = CUBE[i+2]*3, d = CUBE[i+3]*3;
      const rest = volume6(p, a, b, c, d);
      expect(rest).toBe(1);
      total += rest / 6;
      const q = p.slice(), flipped = p.slice();
      q[d] = flipped[d] = 0.3;
      projectVolume(q, a, b, c, d, rest, 0.3);
      projectVolume(flipped, a, c, b, d, -rest, 0.3);
      for (let f = 0; f < 24; f++) expect(q[f]).toBeCloseTo(flipped[f], 12);
    }
    expect(total).toBeCloseTo(1);
  });

  it('preserves the centroid, accepts pinned corners and converges at fixed compliance', () => {
    const p = Float64Array.of(0,0,0, 1,0,0, 0,1,0, 0,0,0.55);
    const q = p.slice();
    projectVolume(p, 0, 3, 6, 9, 1, 0.01);
    expect(Math.abs(1 - volume6(p, 0, 3, 6, 9))).toBeLessThan(0.15);
    for (let j = 0; j < 3; j++) expect(p[j]+p[j+3]+p[j+6]+p[j+9]).toBeCloseTo(q[j+3]+q[j+6]+q[j+9], 12);
    const weights = Float32Array.of(0, 0, 0, 1);
    let lambda = 0;
    for (let i = 0; i < 7; i++) lambda = projectVolume(q, 0, 3, 6, 9, 1, 0.5, lambda, weights);
    expect(Array.from(q.slice(0,9))).toEqual([0,0,0, 1,0,0, 0,1,0]);
    expect(q[11]).toBeCloseTo(0.85, 12);
    expect(lambda).toBeCloseTo(0.3, 12);
  });
});

function scene() {
  const grid = new VolumeShape(0, 1, 1.56, 1, Array.from({ length: BODY_Y }, (_, j) =>
    ({ x: 0, z: 0, rx: 0.16, rz: 0.11, bone: j >= 3 ? 3 : 2 })));
  const size = grid.anchoring.length;
  const motion = new Float32Array(6*size), frame = new Float32Array(4*size), v = frame.slice();
  for (let k = 3; k < frame.length; k += 4) frame[k] = 1;
  const cuts = { region: 0, pressure: new Uint8Array(grid.corners.length/32), edge: new Uint8Array(grid.links.length/2) };
  const run = (turn?: Quaternion[]) => pressMounted(grid, motion, frame, v, cuts, turn);
  return { grid, motion, frame, v, cuts, run };
}

describe('reciprocal support under the body surface', () => {
  it('brakes a moving frame, shares pressure and releases it when the spring reverses', () => {
    const { motion, frame, v, run } = scene();
    frame[2] = 0.006;
    run();
    expect(v[2]).toBeLessThan(0);
    expect(motion[2]).toBeGreaterThan(0);
    expect(motion.slice(6).some(Boolean)).toBe(true);
    const sum = motion.reduce((a, x, i) => a + (i%6 === 5 ? x : 0), 0);
    expect(sum * 0.23 + v[2]).toBeCloseTo(0, 9);
    frame[2] = v[2] = 0;
    run();
    expect(v[2]).toBeGreaterThan(0);
  });

  it('does not conduct pressure through a parted cell, a severed edge or a missing node', () => {
    for (const mode of ['cell', 'edge', 'hidden']) {
      const { motion, frame, cuts, grid, run } = scene();
      frame[2] = 0.006;
      if (mode === 'cell') cuts.pressure[0] = 255;
      if (mode === 'edge') cuts.edge[grid.cellEdges[0]] = 255;
      if (mode === 'hidden') {
        frame[7] = 0;
        motion.fill(0.003, 6, 12);
      }
      run();
      expect(motion[2]).toBeGreaterThan(0);
      expect(motion.slice(6).some(Boolean)).toBe(false);
    }
  });

  it('releases a scored mount before a travelling split finishes without disabling the far side', () => {
    const { grid, frame, v, motion, cuts } = scene();
    const scored = new Uint32Array(cuts.pressure.length);
    scored[0] = 0x8010aa;
    frame[2] = frame[frame.length - 2] = 0.006;
    pressMounted(grid, motion, frame, v, { ...cuts, scored });
    expect(v[2]).toBe(0);
    expect(v[v.length - 2]).toBeLessThan(0);
    expect(motion[2]).toBeGreaterThan(0);
    expect(motion.slice(6, 6 * grid.x * grid.z).some(Boolean)).toBe(false);
  });

  it('transports the motion across a bent torso without injecting pose energy', () => {
    const a = scene(), b = scene();
    const turn: Quaternion[] = [];
    turn[3] = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const row = b.grid.x * b.grid.z;
    b.run(turn);
    expect(b.motion.some(Boolean)).toBe(false);
    a.frame[8*row] = b.frame[8*row+2] = 0.006;
    a.run(); b.run(turn);
    expect(b.motion.slice(18*row).some(Boolean)).toBe(true);
    for (let j = 0; j < b.motion.length; j += 3) {
      const d = new Vector3().fromArray(b.motion, j);
      if (j < row*18) d.applyQuaternion(turn[3]);
      expect(d.distanceTo(new Vector3().fromArray(a.motion, j))).toBeLessThan(1e-9);
    }
  });

  it('limits sudden reversals and separates scratch from simulation state', () => {
    const { grid, frame, motion, v, run } = scene();
    for (let step = 0; step < 48; step++) {
      frame[2] = step % 2 ? -0.018 : 0.018;
      v[2] = frame[2] * 0.5;
      run();
      expect(Math.hypot(motion[0], motion[1], motion[2] - frame[2])).toBeLessThanOrEqual(0.012001);
    }
    frame.fill(0);
    for (let k = 3; k < frame.length; k += 4) frame[k] = 1;
    v.fill(0); motion.fill(0);
    pressMounted(grid, motion, frame, v);
    expect(motion.some(Boolean)).toBe(false);
  });
});

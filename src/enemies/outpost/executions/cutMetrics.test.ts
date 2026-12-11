/**
 * The katana's per-cut numbers (katana plan section 9.2) from a made-up history: one swing in the upright plane z = 0, the
 * point 1 m from a fixed pivot. Wind up from 0 to 120 degrees by 0.31 s, stand still to 0.36, cut down through 150 degrees
 * to -30 by 0.44 with the edge leading, stop dead.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HIST_STRIDE, cutMetrics, fastRun, writeRow } from './cutMetrics';

const RAD = Math.PI / 180;
function angleAt(t: number): number {
  if (t <= 0.2) return 0;
  if (t <= 0.31) return 120 * ((t - 0.2) / 0.11);
  if (t <= 0.36) return 120;
  if (t <= 0.44) return 120 - 150 * ((t - 0.36) / 0.08);
  return -30;
}

function swing(edgeSign = 1): { h: Float64Array; n: number } {
  const n = 61;
  const h = new Float64Array(n * HIST_STRIDE);
  const tip = new THREE.Vector3(), mono = new THREE.Vector3(), edge = new THREE.Vector3(), flat = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = 0.2 + i / 60;
    const a = angleAt(t) * RAD;
    dir.set(Math.cos(a), Math.sin(a), 0);
    tip.copy(dir);
    mono.copy(dir).multiplyScalar(0.8);
    // Cutting down (the angle falling), the edge faces the way the point moves: (sin, -cos).
    edge.set(Math.sin(a), -Math.cos(a), 0).multiplyScalar(edgeSign);
    writeRow(h, i, t, tip, mono, edge, flat, dir);
  }
  return { h, n };
}

describe('the cut numbers (C9)', () => {
  it('a good cut: wind-up, still at the top, a fast arc with the edge leading, a dead stop, in the slice plane', () => {
    const { h, n } = swing();
    const c = cutMetrics(h, n, [{ from: 0.36, to: 0.44 }], { at: 0.44, point: [0.5, 0, 0], normal: [0, 0, 1] });
    // Away from the end (-30 degrees) from 0 to 120 degrees: 1.93 - 0.52 m.
    expect(c.windup[0]!.dist).toBeCloseTo(1.414, 1);
    expect(c.windup[0]!.still).toBeGreaterThanOrEqual(0.03);
    expect(c.windup[0]!.still).toBeLessThan(0.08);
    // 150 degrees at 1 m: 2.62 m in 0.08 s.
    expect(c.cutTip[0]!.metres).toBeCloseTo(2.618, 1);
    expect(c.cutTip[0]!.secs).toBeGreaterThan(0.06);
    // To the frame: the 0.08 s arc straddles a frame at each end at 60 fps.
    expect(c.cutTip[0]!.secs).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(c.stop[0]!.secs).toBeLessThan(0.05);
    expect(c.stop[0]!.still).toBeGreaterThan(0.08);
    expect(c.edgeLead).toBeLessThan(5);
    expect(c.planeErr!.deg).toBeLessThan(1);
    expect(c.planeErr!.cm).toBeLessThan(0.5);
  });

  it('the back leading reads 180 degrees; a flat cut is measured against the flat face', () => {
    const back = swing(-1);
    expect(cutMetrics(back.h, back.n, [{ from: 0.36, to: 0.44 }]).edgeLead).toBeGreaterThan(170);
    expect(cutMetrics(back.h, back.n, [{ from: 0.36, to: 0.44, backEdge: true }]).edgeLead).toBeLessThan(5);
    const { h, n } = swing();
    // The flat face (+-Z) is square to the motion: a cut asked to lead with the flat is 90 degrees off.
    expect(cutMetrics(h, n, [{ from: 0.36, to: 0.44, flat: true }]).edgeLead).toBeGreaterThan(85);
  });

  it('a slice on another plane: its angle and distance', () => {
    const { h, n } = swing();
    // Tilted 30 degrees about the x axis, through a point 5 cm off the swing plane.
    const nrm = [0, Math.sin(30 * RAD), Math.cos(30 * RAD)] as const;
    const c = cutMetrics(h, n, [{ from: 0.36, to: 0.44 }], { at: 0.44, point: [0.5, 0, 0.05], normal: nrm });
    expect(c.planeErr!.deg).toBeCloseTo(30, 0);
    expect(c.planeErr!.cm).toBeGreaterThan(1);
  });

  it('noWind and noStop leave those numbers out; no history gives NaN per cut', () => {
    const { h, n } = swing();
    const c = cutMetrics(h, n, [{ from: 0.36, to: 0.44, noWind: true, noStop: true }]);
    expect(Number.isNaN(c.windup[0]!.dist)).toBe(true);
    expect(Number.isNaN(c.stop[0]!.secs)).toBe(true);
    const none = cutMetrics(new Float64Array(0), 0, [{ from: 0.1, to: 0.2 }]);
    expect(none.cutTip).toHaveLength(1);
    expect(Number.isNaN(none.cutTip[0]!.secs)).toBe(true);
    expect(none.planeErr).toBeNull();
  });

  it('the flick\'s snap: the last run of fast frames', () => {
    const { h } = swing();
    // Up to the frame after the cut's stop: the cut is the last fast run, about 0.08 s.
    const upTo = Math.round((0.46 - 0.2) * 60) + 1;
    const snap = fastRun(h, upTo);
    expect(snap).toBeGreaterThan(0.06);
    // Frames straddle the 0.08 s cut at 60 fps: one frame of slack either side.
    expect(snap).toBeLessThanOrEqual(0.1 + 1e-9);
  });
});

describe('a thrust is judged point first (review fix 3)', () => {
  /** The stab's plunge: the blade upright, point down, driven 0.44 m straight down in 0.08 s; `tilt` leans the blade. */
  function plunge(tilt = 0): { h: Float64Array; n: number } {
    const n = 40;
    const h = new Float64Array(n * HIST_STRIDE);
    const dir = new THREE.Vector3(Math.sin(tilt * RAD), -Math.cos(tilt * RAD), 0);
    const edge = new THREE.Vector3(0, 0, 1), flat = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const t = 0.2 + i / 60;
      const y = 1.05 - (t <= 0.36 ? 0 : t >= 0.44 ? 0.44 : 0.44 * ((t - 0.36) / 0.08) ** 2);
      const tip = dir.clone().multiplyScalar(0.86).add(new THREE.Vector3(0, y, 0));
      const mono = dir.clone().multiplyScalar(0.66).add(new THREE.Vector3(0, y, 0));
      writeRow(h, i, t, tip, mono, edge, flat, dir);
    }
    return { h, n };
  }
  it('point-first travel reads under 1 degree as a thrust (90 as a cut)', () => {
    const { h, n } = plunge();
    expect(cutMetrics(h, n, [{ from: 0.36, to: 0.44, thrust: true }]).edgeLead).toBeLessThan(1);
    expect(cutMetrics(h, n, [{ from: 0.36, to: 0.44 }]).edgeLead).toBeCloseTo(90, 0);
  });
  it('a blade leaning 30 degrees off the travel reads 30; per cut in `leads`', () => {
    const { h, n } = plunge(30);
    const c = cutMetrics(h, n, [{ from: 0.36, to: 0.44, thrust: true }]);
    expect(c.edgeLead).toBeCloseTo(30, 0);
    expect(c.leads).toHaveLength(1);
    expect(c.leads[0]).toBeCloseTo(30, 0);
  });
});

describe('a body turn is not blade motion (the spin cut)', () => {
  /**
   * The spin cut, made up: the blade flat, its point 1 m out from the eye in the player's frame. Wound back to 1 rad by
   * 0.34 s, held there (the coil) while the whole player turns 6.58 rad from 0.38 to 0.74 s, cut through 2.5 rad from 0.64
   * to 0.74, stopped dead. In the world the turn alone moves the point at 18 m/s from 0.38 on. `bodyToo` false writes no
   * player-frame point (the rows as they were before it existed: the world point stands in).
   */
  function spin(bodyToo = true): { h: Float64Array; n: number } {
    const n = 50;
    const h = new Float64Array(n * HIST_STRIDE);
    const body = new THREE.Vector3(), tip = new THREE.Vector3(), mono = new THREE.Vector3(), dir = new THREE.Vector3();
    const edge = new THREE.Vector3(), flat = new THREE.Vector3(0, 1, 0), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const t = 0.2 + i / 60;
      const alpha = t <= 0.2 ? 0 : t <= 0.34 ? (t - 0.2) / 0.14 : t <= 0.64 ? 1 : t <= 0.74 ? 1 - 2.5 * ((t - 0.64) / 0.1) : -1.5;
      const yaw = t <= 0.38 ? 0 : t <= 0.74 ? 6.58 * ((t - 0.38) / 0.36) : 6.58;
      body.set(Math.sin(alpha), 0, -Math.cos(alpha));
      tip.copy(body).applyAxisAngle(up, yaw);
      dir.copy(tip);
      mono.copy(tip).multiplyScalar(0.8);
      edge.crossVectors(up, dir);
      writeRow(h, i, t, tip, mono, edge, flat, dir, bodyToo ? body : tip);
    }
    return { h, n };
  }
  const CUT = [{ from: 0.64, to: 0.74 }];

  it('the coil reads still through the turn; the arc is the cut alone; the stop is dead', () => {
    const { h, n } = spin();
    const c = cutMetrics(h, n, CUT);
    // Still from 0.34 to the cut at 0.64 in the player's frame (to the frame).
    expect(c.windup[0]!.still).toBeGreaterThan(0.25);
    // 1 rad back from the start, measured against the cut's end at -1.5 rad: 2 sin 1.25 - 2 sin 0.75 = 0.535 m.
    expect(c.windup[0]!.dist).toBeCloseTo(0.535, 1);
    // The 0.10 s arc, straddling a frame at most at each end; it no longer reaches back into the turn.
    expect(c.cutTip[0]!.secs).toBeGreaterThan(0.08);
    expect(c.cutTip[0]!.secs).toBeLessThanOrEqual(0.1 + 1 / 60 + 1e-9);
    expect(c.stop[0]!.secs).toBeLessThan(0.05);
    expect(c.stop[0]!.still).toBeGreaterThan(0.2);
  });

  it('read in the world alone, the same history hides the coil and stretches the arc into the turn', () => {
    const { h, n } = spin(false);
    const c = cutMetrics(h, n, CUT);
    expect(c.windup[0]!.still).toBeLessThan(0.02);
    expect(c.cutTip[0]!.secs).toBeGreaterThan(0.12);
  });
});

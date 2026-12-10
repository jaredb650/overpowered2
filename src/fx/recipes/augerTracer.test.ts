import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FxCore } from '../core';
import { AUGER_TRACER, augerRingStations } from './augerTracer';
import { tracer } from './muzzle';

function makeCore(now = 5, eye = new THREE.Vector3(0, 1.6, 0)) {
  const linesTracer = vi.fn();
  const linesBeam = vi.fn();
  const linesBolt = vi.fn();
  const vaporAdd = vi.fn();
  const trailRingsAdd = vi.fn();
  const shimmerTube = vi.fn();
  const shimmerHoop = vi.fn();
  const shimmerPulse = vi.fn();
  const smokeAdd = vi.fn();
  const smokeBegin = vi.fn();

  const core = {
    now,
    birth: now - 1 / 60,
    ctx: { render: { camera: { position: eye } } },
    lines: { tracer: linesTracer, beam: linesBeam, bolt: linesBolt },
    vapor: { add: vaporAdd },
    trailRings: { add: trailRingsAdd },
    shimmer: { tube: shimmerTube, hoop: shimmerHoop, pulse: shimmerPulse },
    smoke: { begin: smokeBegin, add: smokeAdd },
  } as unknown as FxCore;

  return {
    core,
    linesTracer,
    linesBeam,
    linesBolt,
    vaporAdd,
    trailRingsAdd,
    shimmerTube,
    shimmerHoop,
    shimmerPulse,
    smokeBegin,
    smokeAdd,
  };
}

describe('augerTracer (20 mm supersonic vortex vapor trail)', () => {
  it('replaces the straight line tracer with a braided helical vapor trail, Mach rings, puffs, and refraction wake', () => {
    const m = makeCore(10);
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(30, 1.5, 0);

    tracer(m.core, from, to, 'auger');

    // Zero plain straight lines or full-length beams.
    expect(m.linesTracer).not.toHaveBeenCalled();
    expect(m.linesBeam).not.toHaveBeenCalled();
    // Only the short fast 20 mm dart + nose.
    expect(m.linesBolt).toHaveBeenCalledTimes(2);
    expect(m.linesBolt.mock.calls[0]![6]).toBe(AUGER_TRACER.bolt.length);
    expect(m.linesBolt.mock.calls[1]![6]).toBe(AUGER_TRACER.nose.length);

    // Turbulent smoky central core + double-braided helical vapor ribbons (negative sOffset = helix radius, opposing phases).
    expect(m.vaporAdd).toHaveBeenCalledTimes(3);
    const sOff0 = m.vaporAdd.mock.calls[0]![11];
    const sOff1 = m.vaporAdd.mock.calls[1]![11];
    const sOff2 = m.vaporAdd.mock.calls[2]![11];
    expect(sOff0).toBe(0);
    expect(sOff1).toBe(-AUGER_TRACER.helixA.radius);
    expect(sOff2).toBe(-AUGER_TRACER.helixB.radius);
    const seed1 = m.vaporAdd.mock.calls[1]![10];
    const seed2 = m.vaporAdd.mock.calls[2]![10];
    expect(seed2 - seed1).toBeCloseTo(Math.PI, 5);

    // Sequential Mach condensation rings + matching refraction hoops + air wake tube + impact pulse.
    const expectedRings = augerRingStations(30, new Float32Array(AUGER_TRACER.rings.max), AUGER_TRACER.rings.first, AUGER_TRACER.rings.max);
    expect(expectedRings).toBeGreaterThanOrEqual(4);
    expect(m.trailRingsAdd).toHaveBeenCalledTimes(expectedRings);
    expect(m.shimmerHoop).toHaveBeenCalledTimes(expectedRings);
    expect(m.shimmerTube).toHaveBeenCalledOnce();
    expect(m.shimmerPulse).toHaveBeenCalledOnce();

    // Swirling lit vapor billows shed along the wake.
    expect(m.smokeAdd.mock.calls.length).toBeGreaterThan(5);
  });

  it('chains seamlessly past a wall at slug arrival time with continuous helix phase', () => {
    const m = makeCore(20);
    const p0 = new THREE.Vector3(0, 1.5, 0);
    const p1 = new THREE.Vector3(12, 1.5, 0);
    const p2 = new THREE.Vector3(13, 1.5, 0); // 1 m wall exit
    const p3 = new THREE.Vector3(28, 1.5, 0);

    tracer(m.core, p0, p1, 'auger');
    tracer(m.core, p2, p3, 'auger');

    const expectedArrive = 20 + 12 / AUGER_TRACER.bolt.speed;
    const secondBirth = m.vaporAdd.mock.calls[3]![2];
    expect(secondBirth).toBeCloseTo(expectedArrive, 6);

    // Helix phase continues smoothly from segment 1 into segment 2.
    const phase1 = m.vaporAdd.mock.calls[1]![10];
    const phase2 = m.vaporAdd.mock.calls[4]![10];
    expect(phase2).toBeCloseTo(phase1 + 12 * AUGER_TRACER.twistRadPerM, 5);

    // Total rings across both segments never exceed rings.max.
    expect(m.trailRingsAdd.mock.calls.length).toBeLessThanOrEqual(AUGER_TRACER.rings.max);
  });

  it('leaves augerSpall on the standard short streak path', () => {
    const m = makeCore(30);
    tracer(m.core, new THREE.Vector3(0, 1, 0), new THREE.Vector3(3, 1, 0), 'augerSpall');
    expect(m.linesTracer).toHaveBeenCalledOnce();
    expect(m.linesBeam).toHaveBeenCalledOnce();
    expect(m.vaporAdd).not.toHaveBeenCalled();
  });
});

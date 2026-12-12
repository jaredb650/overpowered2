import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { makeCtx } from '../sandbox/harness';
import { FastTrailTuning, GibTrail, TrailTuning } from './trail';

function flight(hz: number, fast: boolean) {
  const ctx = makeCtx();
  const trail = new GibTrail(ctx);
  const owner = {};
  const ribbon = trail.open(owner, fast);
  const velocity = new THREE.Vector3(fast ? 125 : 8, 0, 0);
  const pos = new THREE.Vector3(0, 5, 0);
  for (let i = 0; i <= hz; i++) {
    ctx.time.tick(1 / hz);
    pos.x = i * velocity.x / hz;
    trail.feed(ribbon, owner, pos, velocity);
    trail.update(1 / hz);
  }
  const chain = new Float32Array(trail.points * BLOOD_STRIDE);
  const count = trail.append(chain, 0);
  return { count, fired: ribbon.fired, chain };
}

describe('airborne trails', () => {
  for (const fast of [false, true]) {
    it(`keeps release spacing and gravity consistent at 20, 60 and 144 Hz (fast=${fast})`, () => {
      const tuning = fast ? FastTrailTuning : TrailTuning;
      const ref = flight(60, fast);
      expect(ref.fired).toBe(1 + Math.floor(1 / tuning.every));
      expect(ref.count).toBe(tuning.globs + 1);
      for (const hz of [20, 144]) {
        const result = flight(hz, fast);
        expect(result.count).toBe(ref.count);
        expect(result.fired).toBe(ref.fired);
        for (let i = 0; i < result.count * BLOOD_STRIDE; i++) expect(result.chain[i]).toBeCloseTo(ref.chain[i]!, 3);
      }
    });
  }
});

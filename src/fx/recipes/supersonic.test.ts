import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { MODS } from '../../weapons/mods';
import { FxCore } from '../core';
import { VAPOR_CAP } from '../layers/vapor';
import { SUPERSONIC, isSupersonic, supersonic } from './supersonic';
import { tracer } from './muzzle';

function makeCore(): { core: FxCore; time: { elapsed: number } } {
  const time = { elapsed: 10, playerElapsed: 10, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const ctx = {
    time,
    render: { scene: new THREE.Scene(), viewScene: new THREE.Scene(), materials: { patch: () => {} }, camera: new THREE.PerspectiveCamera() },
  } as unknown as Ctx;
  return { core: new FxCore(ctx), time };
}

function live(ring: { cap: number; deaths: Float64Array }, now: number): number {
  let n = 0;
  for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++;
  return n;
}

describe('the fast rifle round (scout, scoutLong)', () => {
  it('is what every long barrel and the Awl fire', () => {
    for (const id of ['gimletLong', 'shearLong', 'awlBarrel'] as const) expect(MODS[id].patch.tracer).toBe('scoutLong');
    expect(isSupersonic('scout')).toBe(true);
    expect(isSupersonic('scoutLong')).toBe(true);
    expect(isSupersonic('sabot')).toBe(false);
    expect(isSupersonic('carbine')).toBe(false);
  });

  it('is a bolt that is seen to travel (two to four frames over 50 m), not a line laid at once', () => {
    for (const k of ['scout', 'scoutLong'] as const) {
      const frames = (50 / SUPERSONIC[k].bolt.speed) * 60;
      expect(frames).toBeGreaterThan(2);
      expect(frames).toBeLessThan(4);
      // The bolt is a fraction of a long shot, so it is a dart and not a ruled line.
      expect(SUPERSONIC[k].bolt.length).toBeLessThan(20);
    }
  });

  it('lays two bolts and one torn wake, and the long barrel bends the air too; the old ruled beams are gone', () => {
    const { core } = makeCore();
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(0, 1.5, -60);
    tracer(core, from, to, 'scoutLong');
    const now = core.now;
    expect(live(core.lines.ring, now)).toBe(2);
    expect(live(core.vapor.ring, now)).toBe(1);
    expect(live(core.shimmer.wake, now)).toBe(1);
    // Both lines are bolts (negative pixel floor marks one) and none is a beam (speed 0).
    const d = core.lines.ring.data;
    const s = core.lines.ring.stride;
    for (let i = 0; i < core.lines.ring.cap; i++) {
      if (core.lines.ring.deaths[i]! <= now) continue;
      expect(d[i * s + 12]).toBeGreaterThan(0);
      expect(d[i * s + 15]).toBeLessThan(0);
    }
    tracer(core, from, to, 'scout');
    expect(live(core.shimmer.wake, now)).toBe(1);
    expect(live(core.vapor.ring, now)).toBe(2);
  });

  it('the wake clears within its linger after the bolt lands', () => {
    const { core, time } = makeCore();
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(0, 1.5, -60);
    supersonic(core, from, to, 'scoutLong');
    const f = SUPERSONIC.scoutLong;
    time.elapsed += 60 / f.bolt.speed + f.vapor.linger - 0.01;
    expect(live(core.vapor.ring, core.now)).toBe(1);
    time.elapsed += 0.02;
    expect(live(core.vapor.ring, core.now)).toBe(0);
  });

  it('a piece past a wall is the same shot: it starts when the bolt gets there', () => {
    const { core } = makeCore();
    const a = new THREE.Vector3(0, 1.5, 0);
    const wall = new THREE.Vector3(0, 1.5, -30);
    const past = new THREE.Vector3(0, 1.5, -30.4);
    const end = new THREE.Vector3(0, 1.5, -80);
    supersonic(core, a, wall, 'scoutLong');
    supersonic(core, past, end, 'scoutLong');
    const v = core.vapor.ring;
    const births: number[] = [];
    for (let i = 0; i < v.cap; i++) if (v.deaths[i]! > core.now) births.push(v.data[i * v.stride + 3]!);
    expect(births.length).toBe(2);
    expect(births[1]! - births[0]!).toBeCloseTo(30 / SUPERSONIC.scoutLong.bolt.speed, 4);
  });

  it('a long magazine stays inside the vapour ring', () => {
    const { core, time } = makeCore();
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(0, 1.5, -80);
    for (let i = 0; i < 60; i++) {
      time.elapsed += 60 / 760;
      supersonic(core, from, to, 'scoutLong');
    }
    expect(live(core.vapor.ring, core.now)).toBeLessThan(VAPOR_CAP / 4);
  });
});

it('uses cold vapor for ordinary bullet-time shots and keeps energy weapons distinct', () => {
  const { core } = makeCore();
  core.ctx.time.slowmo = 0.25;
  const from = new THREE.Vector3(0, 1, 0);
  const to = new THREE.Vector3(0, 1, -35);
  for (const kind of ['carbine', 'enemy', 'mattockBuck', 'scoutLong'] as const) tracer(core, from, to, kind);
  expect(live(core.lines.ring, core.now)).toBe(0);
  const v = core.vapor.ring;
  expect(live(v, core.now)).toBe(4);
  for (let i = 0; i < v.cap; i++) {
    if (v.deaths[i] <= core.now) continue;
    expect(Array.from(v.data.slice(i * v.stride + 16, i * v.stride + 19))).toEqual([0, 0, 0]);
  }
  tracer(core, from, to, 'plasma');
  expect(live(core.lines.ring, core.now)).toBe(1);
  core.ctx.time.slowmo = 1;
  tracer(core, from, to, 'carbine');
  expect(live(core.lines.ring, core.now)).toBe(2);
});

it.each(['piledriver', 'piledriverRaufoss'] as const)('gives %s a travelling bolt and a wake short enough for automatic fire', kind => {
  const { core } = makeCore();
  tracer(core, new THREE.Vector3(), new THREE.Vector3(0, 0, -50), kind);
  expect(live(core.lines.ring, core.now)).toBe(2);
  expect(live(core.vapor.ring, core.now)).toBe(1);
  expect(live(core.shimmer.wake, core.now)).toBe(1);
  expect(SUPERSONIC[kind].vapor.linger).toBeLessThan(0.24);
});

it('draws a moving, torn wake for each Mattock pellet without overlaying a straight beam', () => {
  const { core } = makeCore();
  const from = new THREE.Vector3(0, 1, 0);
  const to = new THREE.Vector3(0, 1, -20);
  const v = core.vapor.ring;
  for (const kind of ['mattockBuck', 'mattockSlug', 'mattockRubber', 'mattockFlash', 'mattockDragon'] as const) {
    tracer(core, from, to, kind);
  }
  for (let i = 0; i < 420; i++) tracer(core, from, to.setX(i / 100), 'mattockDart');
  expect(live(core.lines.ring, core.now)).toBe(0);
  expect(live(v, core.now)).toBe(425);
  for (let i = 0; i < 425; i++) {
    const o = i * v.stride;
    expect(v.data[o + 12]).toBeGreaterThan(0); // travelling head
    expect(v.data[o + 15]).toBeLessThan(0); // pellet breakup
  }
  expect(v.data[5 * v.stride + 14]).not.toBe(v.data[6 * v.stride + 14]);
  expect(live(v, core.now + 0.6)).toBe(0);
});

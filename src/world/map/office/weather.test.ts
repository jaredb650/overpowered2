import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { officeLook } from './look';
import { LV } from './plan';
import { createWeather, RoofMap } from './weather';

const slab = (x: number, y: number, z: number) => ({ basePos: new THREE.Vector3(x, y, z), half: new THREE.Vector3(2, 0.2, 2), baseQuat: new THREE.Quaternion(), state: 'intact' });

describe('rain on the Office', () => {
  it('comes in where the roof has gone, lands on the floor below, and is shut out again on a restart', () => {
    const roof = slab(-20, LV.roof - 0.2, 0), floor = slab(-20, LV.f2 - 0.2, 0);
    let hear: (c: never, n: never) => void = () => {};
    const map = new RoofMap({ onRelease: fn => { hear = fn as never; return () => {}; }, getCluster: () => ({ nodes: [roof, floor] }) as never });
    const before = map.tops.slice(), wetter = () => [...map.tops].filter((y, i) => y !== before[i]);
    const go = (n: typeof roof) => { n.state = 'released'; hear(null as never, n as never); map.update(1); };
    go(roof);
    expect(wetter().length).toBeGreaterThanOrEqual(64);
    expect(wetter().every(y => Math.abs(y - LV.f2) < 1e-4)).toBe(true);
    go(floor);
    expect(wetter().every(y => y < 0.02)).toBe(true);
    map.reset();
    expect(wetter()).toEqual([]);
  });

  it('is for the night only: by day none falls and no drops run down the glass', () => {
    // Steam at the grates in both, and rain beside it.
    const drawn = (day: boolean): number => createWeather({} as never, { render: { qualityLevel: 2 } } as never, day, { onRelease: () => () => {}, getCluster: () => null } as never).root.children.length;
    expect([drawn(false), drawn(true)]).toEqual([2, 1]);
    // World hangs drops on the panes where this is 1.
    expect([officeLook(false).rain, officeLook(true).rain === 1]).toEqual([1, false]);
  });
});

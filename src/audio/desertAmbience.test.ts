import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AudioSystem, LoopOptions } from '../core/contracts';
import { Kit } from '../world/kit/kit';
import { MapSpec } from '../world/map/spec';
import { Physics } from '../physics/Physics';
import { authorDesert } from '../world/map/desert';
import { lookup } from './catalog';
import { DesertAmbience, desertZones } from './desertAmbience';

describe("Surplus's air", () => {
  it('has a scene for every zone of the map, all from local recipes', async () => {
    const spec = new MapSpec();
    authorDesert(new Kit(await Physics.create()), spec);
    expect(Object.keys(desertZones).sort()).toEqual(spec.zones.map(z => z.id).sort());
    for (const s of Object.values(desertZones)) {
      for (const name of [s.air, s.works]) if (name) expect(lookup('dune_' + name)).toMatchObject({ kind: 'synth', loop: true });
      for (const name of s.details) expect(lookup('dune_' + name)).toMatchObject({ kind: 'synth', loop: false });
    }
  });

  it('changes air with the room, keeps one air across rooms that share it, and holds its small sounds while someone talks', () => {
    const startLoop = vi.fn((_: string, o: LoopOptions) => ({ alive: true, o, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() }));
    const playTracked = vi.fn(() => ({ startedAt: 0, stop: vi.fn() }));
    const audio = { startLoop, playTracked } as unknown as AudioSystem, a = new DesertAmbience(), feet = new Vector3();
    expect(a.update(audio, null, 'desert-warren', feet, 0)).toBe('scrapyard');
    a.update(audio, null, 'desert-terraces', feet, 1);
    expect(startLoop.mock.calls.map(c => c[0])).toEqual(['dune_town', 'dune_cloth']);
    a.update(audio, null, 'desert-sewer', feet, 2);
    expect(startLoop.mock.calls.slice(2).map(c => c[0])).toEqual(['dune_hollow', 'dune_drain']);
    a.update(audio, null, 'desert-sewer', feet, 30, true);
    expect(playTracked).not.toHaveBeenCalled();
    a.update(audio, null, 'desert-sewer', feet, 31);
    expect(playTracked).toHaveBeenCalledOnce();
    a.reset(0.2);
    expect(startLoop.mock.results[2]!.value.stop).toHaveBeenCalledWith(0.2);
  });
});

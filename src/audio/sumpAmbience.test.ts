import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AudioSystem, LoopOptions } from '../core/contracts';
import { SUMP_MAPS, SUMP_POWER, SUMP_SECTIONS as S, SUMP_SIGNALS as SIG, type SumpMapId } from '../campaign/sump/ids';
import { SPACES as rim } from '../world/map/sumpRim/plan';
import { SUMP_WORKS_ZONES } from '../world/map/sumpWorks';
import { SPACES as deep } from '../world/map/sumpDeep/plan';
import { SPACES as kettle } from '../world/map/sumpKettle/plan';
import { lookup } from './catalog';
import { isSumpMap, SumpAmbience, sumpSections, sumpZones } from './sumpAmbience';

function rig(map: SumpMapId, id: string) {
  const ambient = new SumpAmbience(map);
  const flags = new Set<string>();
  const story = { beat: { id }, heardSignal: (s: string) => flags.has(s) };
  const feet = new Vector3();
  const oneShot = { startedAt: 0, stop: vi.fn() };
  const startLoop = vi.fn((name: string, options: LoopOptions) => ({
    name, options, alive: true, setPosition: vi.fn(), setVolume: vi.fn(), setPitch: vi.fn(), stop: vi.fn(),
  }));
  const play = vi.fn(() => oneShot);
  const duck = vi.fn();
  const audio = { startLoop, playTracked: play, duck } as unknown as AudioSystem;
  const visit = (time: number, zone: string | null = null, talking = false) =>
    ambient.update(audio, story, zone, feet, time, talking);
  const loop = (n: number) => startLoop.mock.results[n]!.value!;
  return { ambient, flags, story, feet, visit, startLoop, loop, play, oneShot, duck };
}

describe('The Sump environment', () => {
  it('covers the four maps, every section and every named room with local synth recipes', () => {
    expect(isSumpMap('crucible')).toBe(false);
    for (const map of Object.values(SUMP_MAPS)) expect(isSumpMap(map)).toBe(true);
    expect(Object.keys(sumpSections).sort()).toEqual(Object.values(S).sort());
    const rooms = [...rim.map(s => 'rim-' + s.id), ...Object.values(SUMP_WORKS_ZONES),
      ...deep.map(s => 'sump-deep-' + s.id), ...kettle.map(s => s.id),
      'terrace', 'gantry-east', 'gantry-west', 'bore', 'rim'];
    expect(Object.keys(sumpZones).sort()).toEqual(rooms.sort());
    for (const scene of [...Object.values(sumpZones), ...Object.values(sumpSections)]) {
      for (const name of [scene.air, scene.machine]) {
        if (!name) continue;
        expect(lookup('pit_' + name)).toMatchObject({ kind: 'synth', loop: true, bus: 'sfx' });
      }
      for (const name of scene.details) {
        expect(lookup('pit_' + name)).toMatchObject({ kind: 'synth', loop: false, priority: 2, recipe: { n: 2 } });
      }
    }
  });

  it('follows the room through backtracking and retries a lost voice without restarting the air', () => {
    const r = rig(SUMP_MAPS.works, S.intakeLock);
    expect(r.visit(0, 'foundry-works-yard')).toBe('foundry');
    expect(r.visit(1, 'transit-works-gallery')).toBe('transit');
    expect(r.loop(1).stop).toHaveBeenCalledOnce();
    expect(r.loop(0).stop).not.toHaveBeenCalled();
    r.loop(2).alive = false;
    r.visit(2, 'transit-works-cross');
    r.visit(3, 'foundry-works-yard');
    expect(r.startLoop.mock.calls.map(c => c[0])).toEqual(['pit_works', 'pit_conveyor', 'pit_fluid', 'pit_fluid', 'pit_conveyor']);
  });

  it('leaves space for speech, then knocks from the glass and waits between events', () => {
    const r = rig(SUMP_MAPS.works, S.vatGallery);
    r.feet.set(45, 0, -22);
    r.visit(0);
    r.visit(10, null, true);
    expect(r.play).not.toHaveBeenCalled();
    expect(r.loop(0).setVolume.mock.calls[0][0]).toBeLessThan(r.loop(0).options.volume!);
    r.visit(11);
    r.visit(19);
    expect(r.play).toHaveBeenCalledExactlyOnceWith('pit_knocks', expect.objectContaining({ position: new Vector3(41, 2.3, -28) }));
    r.visit(30);
    expect(r.play).toHaveBeenCalledTimes(2);
    expect(r.play).not.toHaveBeenLastCalledWith('pit_knocks', expect.anything());
  });

  it('slows the ballast, drops both layers, restores just the air, and clears the blackout on redeploy', () => {
    const r = rig(SUMP_MAPS.deep, S.tallowBlackout);
    r.visit(0);
    r.flags.add(SUMP_POWER.breakers);
    r.visit(1);
    expect(r.loop(1).setPitch).toHaveBeenCalledWith(0.78, 0.55);
    r.flags.add(SUMP_POWER.lightsOut);
    r.visit(4);
    expect(r.loop(1).stop).toHaveBeenCalledWith(0.09);
    r.visit(5.5);
    expect(r.loop(0).setVolume).toHaveBeenLastCalledWith(0, 0.09);
    expect(r.duck).toHaveBeenLastCalledWith(1, 0.42);
    r.visit(5.75);
    expect(r.loop(0).setVolume).toHaveBeenLastCalledWith(expect.closeTo(0.46), 1.35);
    r.visit(7);
    expect(r.play).toHaveBeenCalledWith('pit_knocks', expect.anything());
    r.ambient.reset(0.1);
    expect(r.oneShot.stop).toHaveBeenCalledWith(0.1);
    expect(r.loop(0).stop).toHaveBeenCalledWith(0.1);
    r.flags.clear();
    r.visit(0);
    expect(r.loop(3).name).toBe('pit_ballast');
  });

  it('responds to shaft depth and to the intakes, lid, visor and rescue', () => {
    const shaft = rig(SUMP_MAPS.works, S.dropShaft);
    shaft.visit(0);
    shaft.feet.y = -32;
    shaft.visit(1);
    expect(shaft.loop(0).setPitch).toHaveBeenCalledWith(0.81, 1.35);
    const r = rig(SUMP_MAPS.kettle, S.remainderBoss);
    r.visit(0);
    expect(r.loop(1).name).toBe('pit_pump');
    r.flags.add(SIG.remainderIntakesDown);
    r.visit(1);
    expect(r.loop(1).stop).toHaveBeenCalledOnce();
    r.flags.add(SIG.lidOpened);
    r.visit(2, 'terrace');
    expect(r.loop(2).name).toBe('pit_draft');
    r.story.beat.id = S.seraphimHack;
    r.visit(3, 'kettle');
    expect(r.loop(3).name).toBe('pit_carrier');
    r.story.beat.id = S.extraction;
    r.visit(4, 'terrace');
    expect(r.loop(4).name).toBe('pit_wind');
    r.flags.add(SIG.extractionBoarded);
    expect(r.visit(5, 'terrace')).toBe('ring');
  });
});

import { describe, expect, it } from 'vitest';
import type { LoopHandle, LoopOptions } from '../core/contracts';
import { lookup } from './catalog';
import { BED_KINDS, BEDS, FireBeds, HOLD } from './fireBeds';

/** A pretend engine: loops that live until stopped, and what was started where. */
function engine() {
  const loops: { id: string; x: number; z: number; volume: number; variant?: number; stopped: boolean; handle: LoopHandle }[] = [];
  const audio = {
    startLoop(id: string, o: LoopOptions = {}): LoopHandle {
      const loop = { id, x: o.position!.x, z: o.position!.z, volume: o.volume ?? 1, variant: o.variant, stopped: false, handle: null as unknown as LoopHandle };
      loop.handle = {
        get alive() { return !loop.stopped; },
        setVolume(v: number) { loop.volume = v; },
        setPitch() {},
        setPosition(p) { loop.x = p.x; loop.z = p.z; },
        stop() { loop.stopped = true; },
      };
      loops.push(loop);
      return loop.handle;
    },
  };
  const playing = (id?: string) => loops.filter(l => !l.stopped && (!id || l.id === id));
  return { audio, loops, playing };
}

const keys = Array.from({ length: 40 }, (_, i) => ({ i }));

describe('fire beds', () => {
  it('has a recorded loop for every kind, set to loop, fading out with distance', () => {
    for (const kind of BED_KINDS) {
      const def = lookup(BEDS[kind].id)!;
      expect(def, kind).toBeDefined();
      expect(def.loop, kind).toBe(true);
      expect(def.kind, kind).toBe('sample');
      expect(def.far, kind).toBe(BEDS[kind].far);
      expect(def.near, kind).toBe(BEDS[kind].near);
    }
  });

  it('hears only the nearest few of a kind, so a big strike is not a wall of noise', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    // Twelve napalm fires in a row, 6 m apart, from 4 m out.
    for (let f = 0; f < 3; f++) {
      for (let i = 0; i < 12; i++) beds.report('napalm', keys[i]!, 4 + i * 6, 0, 0, 1);
      beds.update(f * 0.25, 0, 0, 0);
    }
    expect(playing('napalm_burning_loop')).toHaveLength(BEDS.napalm.cap);
    expect(playing().map(l => l.x).sort((a, b) => a - b)).toEqual([4, 10]);
    expect(beds.stats('napalm')).toEqual({ sources: 12, heard: 2 });
  });

  it('caps each kind on its own', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    for (const kind of BED_KINDS) for (let i = 0; i < 8; i++) beds.report(kind, keys[i]!, 2 + i * 5, 0, 0, 1);
    beds.update(0, 0, 0, 0);
    for (const kind of BED_KINDS) expect(playing(BEDS[kind].id), kind).toHaveLength(BEDS[kind].cap);
    expect(playing()).toHaveLength(BED_KINDS.reduce((n, k) => n + BEDS[k].cap, 0));
  });

  it('hears two sources of a kind side by side as one: a man burning in a phosphorus cloud is the cloud', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    const cloud = {}, man = {}, far = {};
    beds.report('wp', cloud, 10, 1, 0, 1);
    beds.report('wp', man, 11.5, 1, 0.5, 0.55);
    beds.report('wp', far, 30, 1, 0, 1);
    beds.update(0, 0, 0, 0);
    expect(playing('wp_sizzle_loop').map(l => l.x).sort((a, b) => a - b)).toEqual([10, 30]);
  });

  it('stops a loop when its fire goes out, and not in a pause', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    const fire = {};
    let t = 0;
    for (; t < 2; t += 1 / 60) {
      beds.report('fire', fire, 5, 0, 0, 0.8);
      beds.update(t, 0, 0, 0);
    }
    expect(playing('fire_burning_loop')).toHaveLength(1);
    // Paused: the world clock stands still, and nothing reports.
    for (let i = 0; i < 300; i++) beds.update(t, 0, 0, 0);
    expect(playing('fire_burning_loop')).toHaveLength(1);
    // Out: no reports while the clock runs.
    const out = t;
    for (; t < out + HOLD + 0.5; t += 1 / 60) beds.update(t, 0, 0, 0);
    expect(playing()).toHaveLength(0);
    expect(beds.stats('fire').sources).toBe(0);
  });

  it('follows a moving source and its level', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    const body = {};
    beds.report('flesh', body, 3, 0, 0, 1);
    beds.update(0, 0, 0, 0);
    beds.report('flesh', body, 6, 0, 2, 0.3);
    beds.update(1 / 60, 0, 0, 0);
    const [loop] = playing('flesh_burning_loop');
    expect(loop!.x).toBe(6);
    expect(loop!.z).toBe(2);
    expect(loop!.volume).toBeCloseTo(0.3);
  });

  it('lets a nearer fire take a far one\'s place, and leaves out what is past earshot', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    let t = 0;
    const step = () => { t += 0.25; beds.update(t, 0, 0, 0); };
    beds.report('fire', keys[0]!, 40, 0, 0, 1);
    beds.report('fire', keys[1]!, 45, 0, 0, 1);
    beds.report('fire', keys[2]!, 500, 0, 0, 1);
    step();
    expect(playing().map(l => l.x).sort((a, b) => a - b)).toEqual([40, 45]);
    beds.report('fire', keys[0]!, 40, 0, 0, 1);
    beds.report('fire', keys[1]!, 45, 0, 0, 1);
    beds.report('fire', keys[3]!, 5, 0, 0, 1);
    step();
    expect(playing().map(l => l.x).sort((a, b) => a - b)).toEqual([5, 40]);
  });

  it('restarts a loop that could not start yet (its sound had not loaded)', () => {
    let fail = true;
    const { audio, playing } = engine();
    const flaky = {
      startLoop(id: string, o?: LoopOptions): LoopHandle {
        const h = audio.startLoop(id, o);
        if (fail) h.stop();
        return h;
      },
    };
    const beds = new FireBeds(flaky);
    const fire = {};
    beds.report('fire', fire, 5, 0, 0, 1);
    beds.update(0, 0, 0, 0);
    expect(playing()).toHaveLength(0);
    fail = false;
    beds.report('fire', fire, 5, 0, 0, 1);
    beds.update(0.3, 0, 0, 0);
    expect(playing()).toHaveLength(1);
  });

  it('stops everything on reset', () => {
    const { audio, playing } = engine();
    const beds = new FireBeds(audio);
    for (const kind of BED_KINDS) beds.report(kind, keys[0]!, 3, 0, 0, 1);
    beds.update(0, 0, 0, 0);
    expect(playing().length).toBe(4);
    beds.reset();
    expect(playing()).toHaveLength(0);
  });
});

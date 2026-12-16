import { Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Landing, Strike } from './contactAcoustics';
import { EchoPaths, ImpactEchoes } from './echo';

const body: Landing = { kind: 'body', wet: false, pool: false, speed: 0, surface: 'concrete', strength: 0.7 };
const strike: Strike = {
  kind: 'strike', gear: false, broken: false, spread: false, opening: 0,
  hard: 0, fracture: 0, dry: 0, mass: 0.8, run: 0, pulse: 0,
};

async function hall() {
  const physics = await Physics.create();
  const ctx = makeCtx({ physics });
  const at = new V(0, 1, -4), ear = new V(0, 1, 0);
  const paths = new EchoPaths();
  const cast = vi.spyOn(physics, 'raycastInto');
  const wall = (x: number, z: number, halfZ: number) =>
    physics.addStaticBox(new V(x, 1, z), new V(0.1, 1, halfZ), null, 'metal');
  const advance = (frames: number) => { for (let i = 0; i < frames; i++) ctx.time.tick(1 / 60); };
  const sample = (layer: Strike | Landing = body, pressure = 0) => paths.sample(ctx, at, ear, layer, pressure);
  return { physics, ctx, at, ear, paths, cast, wall, advance, sample };
}

describe('world-space contact paths', () => {
  it('places a reflection on the actual wall between source and listener and tracks the ear', async () => {
    const { physics, ear, paths, wall, advance, sample, cast } = await hall();
    wall(2.1, -2, 4);
    physics.flushQueries();
    sample();
    expect(paths.point[0].x).toBeCloseTo(2);
    expect(paths.point[0].z).toBeCloseTo(-2);
    expect(paths.delay[0]).toBeCloseTo((Math.sqrt(32) - 4) / 343, 5);
    expect(paths.gain[0]).toBeGreaterThan(0.25);
    expect(paths.gain[1]).toBe(0);
    expect(cast.mock.calls.length).toBeLessThanOrEqual(13);
    const n = cast.mock.calls.length;
    advance(2);
    ear.x = 1;
    sample();
    expect(cast).toHaveBeenCalledTimes(n);
    expect(paths.gain).toEqual([0, 0]);
    advance(4);
    sample();
    expect(paths.point[0].z).toBeCloseTo(-4 / 3);
    expect(paths.delay[0]).toBeCloseTo((5 - Math.sqrt(17)) / 343, 5);
    physics.world.free();
  });

  it('rejects a short wall and tests both legs at the mirror point', async () => {
    for (const scenario of ['doorway', 'blocked source', 'blocked return']) {
      const { physics, paths, wall, sample } = await hall();
      wall(2.1, -4, scenario === 'doorway' ? 0.6 : 5);
      if (scenario !== 'doorway') wall(1, scenario === 'blocked source' ? -3 : -1, 0.2);
      physics.flushQueries();
      sample();
      expect(paths.gain, scenario).toEqual([0, 0]);
      expect(paths.cover).toBe(0);
      physics.world.free();
    }
  });

  it('does not carry a screen across the room and notices when it moves away', async () => {
    const { physics, ear, paths, sample, advance, cast } = await hall();
    const screen = physics.addStaticBox(new V(0, 1, -2), new V(1, 1, 0.1), null, 'concrete');
    physics.flushQueries();
    sample();
    expect(paths.cover).toBe(1);
    ear.x = 3;
    sample();
    expect(paths.cover).toBe(0);
    ear.x = 0;
    physics.world.removeCollider(screen, true);
    physics.flushQueries();
    const n = cast.mock.calls.length;
    advance(6);
    sample();
    expect(paths.cover).toBe(1);
    expect(cast).toHaveBeenCalledTimes(n);
    advance(6);
    sample();
    expect(paths.cover).toBe(0);
    expect(cast.mock.calls.length).toBeGreaterThan(n);
    physics.world.free();
  });

  it('keeps a survey for a fresh strike after a stray piece, with no extra surveys for rapid hits', async () => {
    const { paths, physics, sample, advance, cast, wall, at } = await hall();
    wall(2.1, -2, 3);
    physics.flushQueries();
    at.x = -3;
    sample({ ...body, kind: 'fragment' });
    const first = cast.mock.calls.length;
    at.x = 0;
    advance(1);
    sample(strike);
    expect(paths.gain[0]).toBeGreaterThan(0.25);
    const second = cast.mock.calls.length;
    expect(second).toBeGreaterThan(first);
    at.x = -3;
    advance(1);
    sample({ ...strike, run: 0.5 });
    expect(paths.gain).toEqual([0, 0]);
    expect(cast).toHaveBeenCalledTimes(second);
    physics.world.free();
  });

  it('shortens the return in a pile, under voice pressure and in a run then releases for a fresh heavy hit', async () => {
    const { paths, physics, sample, advance, cast, wall } = await hall();
    wall(-2.1, -2, 3);
    wall(2.1, -2, 3);
    physics.flushQueries();
    const rng = vi.spyOn(Math, 'random');
    sample(strike);
    const send = paths.send, span = paths.span, gain = paths.gain[0], rays = cast.mock.calls.length;
    expect(paths.point[0].x * paths.point[1].x).toBeLessThan(0);
    for (let i = 0; i < 4; i++) { advance(1); sample(); }
    expect(cast).toHaveBeenCalledTimes(rays);
    expect(paths.span).toBeLessThan(span * 0.5);
    expect(paths.gain[1]).toBe(0);
    expect(paths.send).toBeLessThan(send * 0.4);
    advance(20);
    sample(strike);
    expect(paths.send).toBeCloseTo(send);
    expect(paths.gain[0]).toBeCloseTo(gain);
    paths.reset();
    sample(strike, 0.76);
    expect(paths.gain[0]).toBeLessThan(gain * 0.4);
    paths.reset();
    sample({ ...strike, run: 1 });
    expect(paths.gain[0]).toBeLessThan(gain * 0.4);
    expect(rng).not.toHaveBeenCalled();
    rng.mockRestore();
    physics.world.free();
  });
});

describe('pooled returns', () => {
  it('uses at most four panners, detaches stolen voices, and lets each delay drain before reuse', () => {
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
    const ac = {
      currentTime: 1,
      createGain: () => ({ ...node(), gain: param() }),
      createDelay: () => ({ ...node(), delayTime: param() }),
      createBiquadFilter: () => ({ ...node(), frequency: param() }),
      createPanner: vi.fn(() => ({ ...node(), positionX: param(), positionY: param(), positionZ: param() })),
    };
    const engine = new ImpactEchoes(ac as unknown as AudioContext, node() as unknown as AudioNode);
    const paths = new EchoPaths();
    paths.gain.fill(0.25);
    paths.delay.fill(0.012);
    paths.span = 0.1;
    paths.point[0].set(-3, 1, -2);
    paths.point[1].set(5, 1, -2);
    const a = node() as unknown as GainNode, b = node() as unknown as GainNode;
    const c = node() as unknown as GainNode;
    engine.connect(a, paths, 1, 1);
    engine.connect(b, paths, 1, 1);
    engine.detach(a);
    engine.detach(a);
    ac.currentTime += 0.11;
    engine.connect(c, paths, ac.currentTime, 1);
    expect(c.connect).not.toHaveBeenCalled();
    expect(a.disconnect).toHaveBeenCalledTimes(2);
    expect(b.disconnect).not.toHaveBeenCalled();
    ac.currentTime += 0.1;
    engine.connect(c, paths, ac.currentTime, 1);
    expect(c.connect).toHaveBeenCalledTimes(2);
    expect(a.disconnect).toHaveBeenCalledTimes(2);
    expect(ac.createPanner).toHaveBeenCalledTimes(4);
    expect(ac.createPanner.mock.results.map(r => r.value.positionX.value)).toEqual([-3, 5, -3, 5]);
  });
});

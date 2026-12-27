import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Breakables } from '../../world/breakables';
import type { AiWorld } from '../aiWorld';
import { CHARGES, FireDrill } from './fireDrill';
import { OutpostSquad } from './squad';
import { makeWorld, man } from './chatter/testKit';

vi.mock('../attacks', async original => ({ ...(await original<object>()), shout: vi.fn() }));
vi.mock('./elite/survivalKit', async original => ({ ...(await original<object>()), holdNozzle: vi.fn(), stowNozzle: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

/** Three men, the first burning, an extinguisher on the wall at x = 3, and water at `pool` if given. Whoever has a route is there at once. */
function yard(pool?: 'pool' | 'rain') {
  const { w, o, soldiers, squads } = makeWorld();
  const q = new OutpostSquad(1, 'Alpha', o);
  squads.push(q);
  const [a, b, c] = [0, 1, 2].map(i => man(q, soldiers, i, i * 2)) as [ReturnType<typeof man>, ReturnType<typeof man>, ReturnType<typeof man>];
  const prop = { alive: true, p: new THREE.Vector3(3, 1, 0), q: new THREE.Quaternion() };
  const props = { props: [prop], extinguisherNear: () => (prop.alive ? 0 : -1), take: vi.fn(() => { prop.alive = false; return true; }), debris: { throw: vi.fn() } } as unknown as Breakables;
  const source = { kind: pool, at: new THREE.Vector3(8, 0, 0), radius: 3, top: 0.25, until: 99 };
  const wet = { sources: pool ? [source] : [], nearest: () => (pool ? source : null), add: vi.fn(() => ({ at: new THREE.Vector3() })) };
  Object.assign(w, { now: 0, director: { clearLine: () => true } });
  Object.assign(o, { w });
  Object.assign(w.ctx, { audio: { play: vi.fn() }, fx: { foam: vi.fn(), splash: vi.fn() }, world: { nav: { nearest: () => true }, objects: { props, wet } } });
  for (const s of soldiers) Object.assign(s.e, { char: { anim: { setPosture: vi.fn(), scriptPosture: vi.fn() } }, burning: 0 });
  const dive = vi.fn(), drill = new FireDrill({ w: w as AiWorld, soldiers, routeTo: () => true, mayHelp: () => true, dive });
  const go = (seconds: number) => { for (let t = 0; t < seconds; t += 0.1) { w.now += 0.1; drill.update(w.now); } };
  const carry = (s: typeof a, seconds: number, walk = () => true) => { for (let t = 0; t < seconds; t += 0.05) { w.now += 0.05; drill.carry(s.e, s, walk); drill.update(w.now); } };
  return { w, a, b, c, drill, go, carry, dive, prop, props, wet };
}
const dice = (v: number) => vi.spyOn(Math, 'random').mockReturnValue(v);

describe('the fire drill', () => {
  it('a burning man may think of the water, or may not', () => {
    dice(0.01);
    const s = yard('rain');
    s.a.e.burning = 3;
    s.go(2);
    expect(s.drill.goal(s.a)).not.toBeNull();
    dice(0.99);
    const p = yard('rain');
    p.a.e.burning = 3;
    p.go(20);
    expect(p.drill.goal(p.a)).toBeNull();
  });

  it('never for white phosphorus or thermite, and no mate wastes powder on it', () => {
    dice(0.01);
    for (const what of [{ burnKind: 'wp' as const }, { burnRate: 3 }]) {
      const s = yard('pool');
      Object.assign(s.a.e, { burning: 3 }, what);
      s.go(4);
      expect(s.drill.goal(s.a)).toBeNull();
      expect(s.drill.stats.sent).toBe(0);
    }
  });

  it('throws himself into the fountain once he is over the rim', () => {
    dice(0.01);
    const s = yard('pool');
    s.a.e.burning = 3;
    s.go(2);
    s.drill.toWater(s.a.e, s.a, () => false);
    expect(s.dive).not.toHaveBeenCalled();
    s.a.e.position.set(6.4, 0, 0);
    s.drill.toWater(s.a.e, s.a, () => false);
    s.drill.toWater(s.a.e, s.a, () => false);
    expect(s.dive).toHaveBeenCalledOnce();
  });

  it('a mate takes the extinguisher off the wall and sprays him. He stops for it', () => {
    dice(0.01);
    const s = yard();
    s.a.e.burning = 3;
    s.go(1.5);
    const mate = [s.b, s.c].find(m => s.drill.busy(m))!;
    expect(mate).toBeDefined();
    mate.e.position.set(3, 0, 0);
    s.carry(mate, 0.1);
    expect(s.props.take).toHaveBeenCalledOnce();
    expect(s.drill.helped(s.a)).toBe(mate);
    mate.e.position.set(1, 0, 0);
    s.carry(mate, 0.6);
    expect(s.wet.add).toHaveBeenCalledWith('foam', expect.anything(), expect.any(Number), expect.any(Number));
    const told: number[] = [];
    s.drill.eachSpray((_, victim) => told.push(victim.e.uid));
    expect(told).toEqual([s.a.e.uid]);
    s.a.e.burning = 0;
    s.carry(mate, 2);
    expect(s.drill.busy(mate)).toBe(false);
    expect(s.props.debris.throw).toHaveBeenCalledOnce();
    expect(CHARGES).toBeGreaterThan(1);
  });

  it('shot off the wall first, there is nothing to fetch, and nobody goes when they think better of it', () => {
    dice(0.01);
    const s = yard();
    s.a.e.burning = 3;
    s.go(1.5);
    const mate = [s.b, s.c].find(m => s.drill.busy(m))!;
    s.prop.alive = false;
    s.carry(mate, 0.1);
    expect([s.drill.busy(mate), s.drill.stats.taken]).toEqual([false, 0]);
    dice(0.99);
    const p = yard();
    p.a.e.burning = 3;
    p.go(10);
    expect(p.drill.stats.sent).toBe(0);
  });
});

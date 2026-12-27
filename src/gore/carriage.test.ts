import { describe, expect, it } from 'vitest';
import { Carriage, CarriageTuning } from './carriage';

const DT = 1 / 60;

/** Ten seconds bent `lean` over a wound. */
function run(hurt: number, woozy: number, lean = 1.1, seed = 3) {
  const c = new Carriage(seed);
  c.hit(hurt);
  const trunk: number[] = [];
  const head: number[] = [];
  let fastest = 0;
  let was = 0;
  for (let i = 0; i < 1200; i++) {
    c.update(DT, { hurt, woozy }, lean, 1);
    trunk.push(lean + c.pitch);
    head.push(c.headRoll);
    if (i > 0) fastest = Math.max(fastest, Math.abs(c.pitch - was) / DT);
    was = c.pitch;
  }
  return { trunk, head, fastest, least: Math.min(...trunk), most: Math.max(...trunk) };
}

describe('how he carries himself', () => {
  it('fights the hunch his wound puts him in, and sags again: the worse he is, the less of it he gets off', () => {
    const fresh = run(0, 0);
    const hurt = run(1, 0);
    expect(fresh.least).toBeLessThan(0.55);
    expect(hurt.least).toBeGreaterThan(fresh.least + 0.1);
    expect(hurt.least).toBeLessThan(0.85);
    // Never one pose for four seconds.
    for (const m of [fresh, hurt]) for (let i = 60; i + 240 < m.trunk.length; i += 30) {
      const s = m.trunk.slice(i, i + 240);
      expect(Math.max(...s) - Math.min(...s)).toBeGreaterThan(0.02);
    }
    expect(hurt.most).toBeGreaterThan(1.1);
  });

  it('leaves a man who only leans into his gun alone', () => {
    const c = new Carriage(1);
    for (let i = 0; i < 600; i++) {
      c.update(DT, { hurt: 0, woozy: 0 }, CarriageTuning.stance, 1);
      expect(Math.abs(c.pitch)).toBeLessThan(1e-6);
      expect(Math.abs(c.roll)).toBeLessThan(0.06);
    }
  });

  it('has a concussed head roll, slowly, and nobody else\u2019s', () => {
    const wide = (h: number[]) => Math.max(...h) - Math.min(...h);
    expect(wide(run(0, 1).head)).toBeGreaterThan(0.4);
    expect(wide(run(1, 0).head)).toBeLessThan(0.1);
    for (const m of [run(0, 0), run(1, 0), run(0, 1)]) expect(m.fastest).toBeLessThan(2.2);
  });
});

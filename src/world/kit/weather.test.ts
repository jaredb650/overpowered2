import { expect, it } from 'vitest';
import type { Kit } from './kit';
import { noise, weather } from './weather';

const bucket = (mat: string, c: number[]) => ({ mat, nv: 1, p: [2.3, 0, 5.1], n: [0, 1, 0], c: Uint8ClampedArray.from(c) });
const kitOf = (...buckets: ReturnType<typeof bucket>[]) => ({ geo: { buckets: new Map(buckets.map((b, i) => [i, b])) } }) as unknown as Kit;

it('noise repeats itself and stays between 0 and 1', () => {
  for (let i = 0; i < 400; i++) {
    const at = [i * 0.37 - 60, i * 0.11, i * -0.53] as const, v = noise(...at);
    expect(v).toBe(noise(...at));
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
});

it('weather shades only the named material and holds a colour at full, not past it', () => {
  const dirt = bucket('dirt', [100, 200, 40, 255]), steel = bucket('steel', [100, 200, 40, 255]);
  weather(kitOf(dirt, steel), { dirt: (_x, _y, _z, up, out) => { out[0] = 0.5; out[1] = 2; out[2] = up; } });
  expect([...dirt.c]).toEqual([50, 255, 40, 255]);
  expect([...steel.c]).toEqual([100, 200, 40, 255]);
});

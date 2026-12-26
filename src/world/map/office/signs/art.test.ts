import { expect, it } from 'vitest';
import { ART, PLACES, SHEET_H, SHEET_W } from './art';

it('gives every sign its own place on the sheet, and draws every one', () => {
  const all = [...PLACES.values()];
  expect(all.length).toBe(Object.keys(ART).length);
  // 4096 is the largest texture some graphics cards take.
  expect(Math.max(SHEET_W, SHEET_H)).toBeLessThanOrEqual(4096);
  for (const [i, p] of all.entries()) {
    expect(p.x >= 4 && p.y >= 4 && p.x + p.w <= SHEET_W - 4 && p.y + p.h <= SHEET_H).toBe(true);
    for (const q of all.slice(i + 1)) expect(p.x + p.w + 4 <= q.x || q.x + q.w + 4 <= p.x || p.y + p.h + 4 <= q.y || q.y + q.h + 4 <= p.y).toBe(true);
  }
  // A letter the typeface lacks throws.
  const c = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true }) as CanvasRenderingContext2D;
  for (const a of Object.values(ART)) a.paint(c, a.w * 1000, a.h * 1000);
});

/** The armour screen's picture from the pixels read back: cropped, turned the pilot's way round, and split into parts. */
import { describe, expect, it } from 'vitest';
import { develop } from './portrait';

describe('the picture of the Frame', () => {
  it('puts the left leg on the left, the hull over it, and leaves out the empty margin', () => {
    const size = 32, px = new Uint8Array(size * size * 4);
    const box = (part: number, x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.set([part * 50, 200, 90, 255], (y * size + x) * 4);
    };
    // Rows are read from the bottom, and the camera faces the Frame: its left leg stands on the picture's right.
    box(1, 8, 12, 4, 12);
    box(1, 20, 24, 4, 12);
    box(2, 8, 24, 12, 20);
    box(3, 8, 12, 20, 24);
    const p = develop(px, size)!;
    expect([p.w, p.h]).toEqual([16, 20]);
    const part = (x: number, y: number) => p.light[y * p.w + x] ? p.part[y * p.w + x] : -1;
    expect(part(1, 19)).toBe(0);
    expect(part(14, 19)).toBe(1);
    expect(part(8, 19)).toBe(-1);
    expect(part(8, 8)).toBe(2);
    expect(part(14, 1)).toBe(3);
    // A line where the hull ends, dimmer inside it.
    expect(p.light[11 * p.w + 1]!).toBeGreaterThan(p.light[7 * p.w + 8]!);
  });

  it('has nothing to show for an empty frame', () => {
    expect(develop(new Uint8Array(16 * 16 * 4), 16)).toBeNull();
  });
});

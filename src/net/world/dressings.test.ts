/** A subtype, his issue and his dressings on the wire (snapshot.ts, version 5): what goes in comes out, beside enemies with none. */
import { describe, expect, it } from 'vitest';
import { MAX_PATCHES as WORN } from '../../enemies/wounds';
import { decodeChunk, encodeChunk, FULL_BYTES, HEADER_BYTES, MAX_PATCHES, type EnemyFrame } from './snapshot';

const man = (uid: number, over: Partial<EnemyFrame> = {}): EnemyFrame => ({
  uid, id: 'trooper', position: [uid, 0, -2], velocity: [0, 0, 1], yaw: 0.5, health: 80, maxHealth: 100, armor: 12, flags: 0, animation: 0, severed: 0, plates: 3, ...over,
});

describe('a subtype and his dressings on the wire', () => {
  const men = [
    man(1),
    man(2, { variant: 17, look: 6 }),
    man(3, { variant: 17, look: 6, bandages: 0b1010_1000_0000_0101, soaks: 0x31400002 | 0, patches: [0x2ffff, 0x1234, 0x30001] }),
    man(4, { plates: 0x81ff_ff07 >>> 0, bandages: 0x2000, soaks: -1 }),
    man(5, { patches: [77] }),
    man(6),
  ];

  it('comes back as it went, every man of them', () => {
    const back = decodeChunk(encodeChunk({ time: 1, tick: 2, wave: 5, enemies: men }))!;
    expect(back.enemies.map(e => e.uid)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const [i, m] of men.entries()) {
      const b = back.enemies[i]!;
      expect(b.variant ?? 0).toBe(m.variant ?? 0);
      expect(b.look ?? 0).toBe(m.look ?? 0);
      expect(b.bandages ?? 0).toBe(m.bandages ?? 0);
      expect(b.soaks ?? 0).toBe(m.soaks ?? 0);
      expect(b.patches ?? []).toEqual(m.patches ?? []);
      expect(b.plates).toBe(m.plates);
      expect(b.health).toBe(80);
    }
  });

  it('costs an ordinary enemy nothing', () => {
    expect(encodeChunk({ time: 1, tick: 2, wave: 5, enemies: [man(1), man(6)] }).byteLength).toBe(HEADER_BYTES + FULL_BYTES * 2);
  });

  it('never sends more patches than a reader takes, and a cut-off record is no chunk at all', () => {
    expect(MAX_PATCHES).toBe(WORN);
    const many = encodeChunk({ time: 1, tick: 2, wave: 5, enemies: [man(1, { patches: Array.from({ length: 9 }, (_, i) => i + 1) })] });
    expect(decodeChunk(many)!.enemies[0]!.patches).toHaveLength(MAX_PATCHES);
    for (let cut = 1; cut < 24; cut++) expect(decodeChunk(many.slice(0, many.byteLength - cut))).toBeNull();
  });
});

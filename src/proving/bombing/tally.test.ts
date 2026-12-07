import { describe, expect, it } from 'vitest';
import { Tally, TALLY_ROWS } from './tally';

describe('damage tally', () => {
  it('counts each kind on its own, and resets to zero', () => {
    const t = new Tally();
    t.add('buildings', 3);
    t.add('soldiers');
    t.add('soldiers');
    t.add('vehicles');
    t.add('defences', 0);
    t.add('defences', -2);
    expect([t.buildings, t.soldiers, t.vehicles, t.defences]).toEqual([3, 2, 1, 0]);
    expect(t.total).toBe(6);
    expect(t.line()).toBe('3 buildings, 2 soldiers, 1 vehicle, 0 air defences');
    const v = t.version;
    t.reset();
    expect([t.buildings, t.soldiers, t.vehicles, t.defences, t.total]).toEqual([0, 0, 0, 0, 0]);
    expect(t.version).toBeGreaterThan(v);
  });

  it('lists the four rows the page shows', () => {
    expect(TALLY_ROWS.map(r => r.kind)).toEqual(['buildings', 'soldiers', 'vehicles', 'defences']);
  });
});

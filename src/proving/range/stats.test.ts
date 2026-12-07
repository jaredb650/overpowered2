import { describe, expect, it } from 'vitest';
import { emptyReadout, fmtDamage, HIT_RING, RangeStats, readoutText, shownDps, sourceLabel, zoneOf } from './stats';

describe('range readout maths', () => {
  it('names where a hit landed', () => {
    expect(zoneOf('head', undefined, false)).toBe('head');
    expect(zoneOf('chest', undefined, true)).toBe('head');
    expect(zoneOf('chest', undefined, false)).toBe('torso');
    expect(zoneOf('abdomen', undefined, false)).toBe('torso');
    expect(zoneOf('forearmL', undefined, false)).toBe('limb');
    expect(zoneOf('shinR', undefined, false)).toBe('limb');
    expect(zoneOf('head', 'stopped', true)).toBe('armour');
    expect(zoneOf('chest', 'through', false)).toBe('armour');
    expect(zoneOf(undefined, undefined, false)).toBe('blast');
  });

  it('keeps the last hit', () => {
    const s = new RangeStats();
    s.onHit(1, 10, 34, 'torso', null, 101.43, 'HARROW');
    expect(s.last).toMatchObject({ damage: 34, zone: 'torso', armour: null, distance: 101.43, weapon: 'HARROW' });
    const t = readoutText(s, 10, emptyReadout());
    expect(t.damage).toBe('34');
    expect(t.zone).toBe('TORSO');
    expect(t.distance).toBe('101.4 M');
    expect(t.weapon).toBe('HARROW');
    s.onHit(1, 10.1, 0, 'armour', 'stopped', 99, 'TACKER');
    const u = readoutText(s, 10.1, emptyReadout());
    expect(u.zone).toBe('ARMOUR');
    expect(u.armour).toBe('STOPPED');
    expect(u.damage).toBe('0.0');
  });

  it('counts damage per second over 1 s and 5 s windows', () => {
    const s = new RangeStats();
    // 10 hits of 20, one every 0.5 s, from t = 0 to t = 4.5.
    for (let i = 0; i < 10; i++) s.onHit(1, i * 0.5, 20, 'torso', null, 50, 'SMG');
    // At 4.5: the last 1 s holds the hits at 3.5, 4.0 and 4.5 (60); the last 5 s holds all ten (200).
    expect(s.dps(4.5, 1)).toBeCloseTo(60, 6);
    expect(s.dps(4.5, 5)).toBeCloseTo(40, 6);
    // Two seconds later the 1 s window is empty and the 5 s one holds 1.5 to 4.5 (7 hits; the window takes its edge).
    expect(s.dps(6.5, 1)).toBe(0);
    expect(s.dps(6.5, 5)).toBeCloseTo(28, 6);
    expect(s.dps(20, 5)).toBe(0);
  });

  it('drops only the oldest hits when the ring is full', () => {
    const s = new RangeStats();
    for (let i = 0; i < HIT_RING + 40; i++) s.onHit(1, 1 + i * 0.001, 1, 'limb', null, 10, 'MINIGUN');
    const now = 1 + (HIT_RING + 39) * 0.001;
    // Every hit is inside 5 s, but only the ring's worth are kept.
    expect(s.dps(now, 5)).toBeCloseTo(HIT_RING / 5, 6);
  });

  it('times a kill from its first hit and counts the shots', () => {
    const s = new RangeStats();
    // Shot 1 misses. Shot 2 hits at t = 1. Shot 3 misses. Shot 4 hits at t = 1.6 and kills.
    s.onShot();
    s.onShot();
    s.onHit(7, 1, 30, 'torso', null, 100, 'HARROW');
    s.onShot();
    s.onShot();
    s.onHit(7, 1.6, 45, 'head', null, 100, 'HARROW');
    s.onKill(7, 1.6, 'HARROW', 100);
    expect(s.lastKill).toMatchObject({ shots: 3, byHits: false, weapon: 'HARROW' });
    expect(s.lastKill!.ttk).toBeCloseTo(0.6, 6);
    const t = readoutText(s, 1.6, emptyReadout());
    expect(t.ttk).toBe('0.60 S');
    expect(t.stk).toBe('3 SHOTS');
    expect(s.following).toBe(0);
  });

  it('counts a one-shot kill as one shot in no time', () => {
    const s = new RangeStats();
    s.onShot();
    s.onHit(3, 5, 200, 'head', null, 300, 'AUGER');
    s.onKill(3, 5, 'AUGER', 300);
    expect(s.lastKill).toMatchObject({ shots: 1, ttk: 0, byHits: false });
    expect(readoutText(s, 5, emptyReadout()).stk).toBe('1 SHOT');
  });

  it('counts hits when nothing was fired (a mounted gun)', () => {
    const s = new RangeStats();
    s.onHit(4, 2, 70, 'torso', null, 150, 'MOUNTED GUN');
    s.onHit(4, 2.125, 70, 'torso', null, 150, 'MOUNTED GUN');
    s.onKill(4, 2.125, 'MOUNTED GUN', 150);
    expect(s.lastKill).toMatchObject({ shots: 2, byHits: true });
    expect(readoutText(s, 2.2, emptyReadout()).stk).toBe('2 HITS');
  });

  it('keeps each target apart and ignores kills it never saw hit', () => {
    const s = new RangeStats();
    s.onShot();
    s.onHit(1, 0, 10, 'limb', null, 10, 'A');
    s.onShot();
    s.onHit(2, 0.5, 10, 'limb', null, 10, 'A');
    s.onKill(99, 1, 'A', 10);
    expect(s.lastKill).toBeNull();
    s.onKill(1, 2, 'A', 10);
    expect(s.lastKill!.ttk).toBeCloseTo(2, 6);
    expect(s.lastKill!.shots).toBe(2);
    expect(s.following).toBe(1);
  });

  it('resets', () => {
    const s = new RangeStats();
    s.onHit(1, 0, 10, 'limb', null, 10, 'A');
    const v = s.version;
    s.reset();
    expect(s.version).toBeGreaterThan(v);
    expect(s.last).toBeNull();
    expect(s.dps(0, 5)).toBe(0);
    expect(s.following).toBe(0);
    expect(readoutText(s, 0, emptyReadout()).damage).toBe('--');
  });

  it('rounds as the screen shows', () => {
    expect(fmtDamage(34.4)).toBe('34');
    expect(fmtDamage(9.96)).toBe('10.0');
    expect(fmtDamage(4.25)).toBe('4.3');
    expect(shownDps(123.4)).toBe(123);
    expect(shownDps(4.26)).toBe(4.3);
  });

  it('names a source by its weapon', () => {
    const names = { harrow: { name: 'Harrow' } };
    expect(sourceLabel('harrow', names)).toBe('HARROW');
    expect(sourceLabel('emplacement', names)).toBe('MOUNTED GUN');
    expect(sourceLabel('ally_emplacement', names)).toBe('ALLY EMPLACEMENT');
  });
});

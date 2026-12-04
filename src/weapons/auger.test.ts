/**
 * The AUGER (docs/proposals/auger.md): its row, its numbers and pure rules (the throw, the fragments' fall-off, the crack, the
 * shove, the brace, the frame cap), and the fragment cones, the crack and the shove as Combat and Weapons run them.
 */
import { describe, expect, it } from 'vitest';
import { WEAPONS, WEAPON_ORDER } from './data';
import {
  AUGER, AUGER_BRACE, augerShove, augerThrow, braceStep, isAugerHit, spallAllowed, spallDamageAt, standsStill, waveDazes,
} from './auger';

const row = WEAPONS.auger;

describe('the AUGER row', () => {
  it('is the 20 mm rifle on key 4 after the Awl: semi-auto, 0.7 s, ten rounds, no spread', () => {
    expect(row.slot).toBe(4);
    expect(row.base).toBe('sabot');
    expect(row.mode).toBe('semi');
    expect(row.interval).toBe(0.7);
    expect(row.magSize).toBe(10);
    expect(row.reloadTime).toBe(2.6);
    expect(row.damage).toBe(450);
    expect(row.spread).toBe(0);
    expect(row.pellets).toBe(1);
    expect(row.round).toBeUndefined();
    const four = WEAPON_ORDER.filter(id => WEAPONS[id].slot === 4);
    expect(four).toEqual(['sabot', 'awl', 'auger', 'autocannon']);
  });
});

describe('the AUGER rules', () => {
  it('throws a kill at 12 m/s for the base round\'s 300 force, clamped 6 to 16', () => {
    expect(augerThrow(300)).toBeCloseTo(12, 6);
    expect(augerThrow(200)).toBeCloseTo(8, 6);
    expect(augerThrow(380)).toBeCloseTo(15.2, 6);
    expect(augerThrow(10)).toBe(AUGER.throwMin);
    expect(augerThrow(1000)).toBe(AUGER.throwMax);
  });

  it('counts only the main round as its hit: fragments are pellets, other guns are not it', () => {
    expect(isAugerHit({ type: 'bullet', source: 'auger' })).toBe(true);
    expect(isAugerHit({ type: 'pellet', source: 'auger' })).toBe(false);
    expect(isAugerHit({ type: 'bullet', source: 'sabot' })).toBe(false);
  });

  it('fragments do full damage at the mouth and half at the end of their range', () => {
    const { body, wall, edge } = AUGER.spall;
    expect(spallDamageAt(body, edge, 0)).toBe(30);
    expect(spallDamageAt(body, edge, body.range)).toBe(15);
    expect(spallDamageAt(body, edge, 2)).toBeCloseTo(24, 6);
    expect(spallDamageAt(wall, edge, 99)).toBe(15);
  });

  it('the crack staggers men beside the path inside 1.2 m, never the one it struck or one past its ends', () => {
    expect(waveDazes(0.8, 0.5)).toBe(true);
    expect(waveDazes(1.2, 0.5)).toBe(true);
    expect(waveDazes(1.6, 0.5)).toBe(false);
    expect(waveDazes(0.2, 0.5)).toBe(false);
    expect(waveDazes(0.8, 0)).toBe(false);
    expect(waveDazes(0.8, 1)).toBe(false);
    expect(AUGER.wave.daze).toBe(0.6);
  });

  it('shoves 2.2 m/s on the ground, 3.5 in the air, nothing in a move or while braced', () => {
    expect(augerShove(true, false, false)).toBe(2.2);
    expect(augerShove(false, false, false)).toBe(3.5);
    expect(augerShove(true, true, false)).toBe(0);
    expect(augerShove(false, true, false)).toBe(0);
    expect(augerShove(true, false, true)).toBe(0);
  });

  it('braces after 0.25 s standing still and unbraces at once on moving', () => {
    let level = 0;
    for (let i = 0; i < 4; i++) level = braceStep(level, 0.05, true, AUGER_BRACE.settle);
    expect(level).toBeCloseTo(0.8, 6);
    level = braceStep(level, 0.05, true, AUGER_BRACE.settle);
    expect(level).toBe(1);
    level = braceStep(level, 0.016, false, AUGER_BRACE.settle);
    expect(level).toBe(0);
    expect(standsStill(true, false, 0.5, AUGER_BRACE.speed)).toBe(true);
    expect(standsStill(true, false, 1.5, AUGER_BRACE.speed)).toBe(false);
    expect(standsStill(false, false, 0, AUGER_BRACE.speed)).toBe(false);
    expect(standsStill(true, true, 0, AUGER_BRACE.speed)).toBe(false);
  });

  it('caps fragment rays a frame: a cone past the cap traces what is left, then none', () => {
    expect(spallAllowed(0, 10, 60)).toBe(10);
    expect(spallAllowed(55, 10, 60)).toBe(5);
    expect(spallAllowed(60, 10, 60)).toBe(0);
    expect(spallAllowed(70, 10, 60)).toBe(0);
  });

  it('throws at most 3 cones and 30 fragments a shot', () => {
    const { body, wall, cones } = AUGER.spall;
    expect(cones).toBe(3);
    expect(cones * Math.max(body.count, wall.count)).toBeLessThanOrEqual(30);
  });
});

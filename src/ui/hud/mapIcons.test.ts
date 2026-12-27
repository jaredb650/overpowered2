import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALLY_TEXT, TIAMAT_HURT_MARK, TIAMAT_MARK } from '../../allies/data';
import type { PickupKind } from '../../core/gameplay';
import { FRAME_MARK } from '../../frame/data';
import { PICKUP_LOOK } from '../../progression/data';
import { MAP_ICONS, pickupIcon } from './mapIcons';

const hue = (c: string): number => {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(c).getHSL(hsl);
  return hsl.h * 360;
};

describe('map icons', () => {
  it('has a different closed shape for each, inside the 24 grid', () => {
    const shapes = Object.values(MAP_ICONS);
    expect(new Set(shapes).size).toBe(shapes.length);
    for (const d of shapes) {
      expect(d).toMatch(/^M[MLHVZ\d. ]+Z$/);
      for (const n of d.match(/[\d.]+/g)!) expect(Number(n)).toBeLessThanOrEqual(24);
    }
  });

  it('gives every pickup a shape, and health, ammo, armour and caches each their own', () => {
    for (const kind of Object.keys(PICKUP_LOOK) as PickupKind[]) expect(MAP_ICONS[pickupIcon(kind)]).toBeTruthy();
    expect(new Set((['health', 'ammo', 'armor', 'weaponCache', 'quad'] as const).map(pickupIcon)).size).toBe(5);
  });

  it('keeps an allied TIAMAT green and the player\'s mech well away from enemy red', () => {
    for (const c of [TIAMAT_MARK, TIAMAT_HURT_MARK]) {
      expect(hue(c)).toBeGreaterThan(85);
      expect(hue(c)).toBeLessThan(150);
    }
    const mech = hue(FRAME_MARK);
    expect(Math.min(mech, 360 - mech)).toBeGreaterThan(60);
    expect(Math.abs(mech - hue(ALLY_TEXT))).toBeGreaterThan(45);
  });
});

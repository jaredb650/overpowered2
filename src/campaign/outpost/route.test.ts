import { describe, expect, it } from 'vitest';
import { MARKS } from '../missions/outpost.places';
import { nextTurn } from './route';

const route = (id: string, x: number, y: number, z: number, mark = 'roofMast') =>
  nextTurn(id, MARKS[mark]!, { x, y, z })?.at;

describe('Outpost directions', () => {
  it('switches from the lip to the real destination after mantling, and back on a fall', () => {
    expect(route('gate', -26, -3, 81)).toEqual([-29, 0, 73]);
    expect(route('gate', -26, 0, 72)).toBeUndefined();
    expect(route('citadel', 0, 0, 15)).toEqual([0, 2, 12]);
    expect(route('citadel', 0, 0, 8)).toEqual([0, 0, -12]);
  });

  it('uses the door of the bunk the player actually picked', () => {
    expect(route('way', 0, 0, -17.5)).toEqual([-13, 0, -17.5]);
    expect(route('way', -13, 0, -17.5)).toEqual([-19, 0, -17.5]);
    for (const [x, entry, exit] of [[-18, -19, -15], [-28, -26, -30], [-39, -41, -37], [-51, -48, -53]] as const) {
      expect(route('way', entry, 0, -17.5)).toEqual([entry, 0, -20]);
      expect(route('way', x, 0, -29)).toEqual([exit, 0, -42.5]);
      expect(route('way', exit, 0, -42)).toEqual([-34, 0, -42.5]);
    }
    expect(route('way', -34, 0, -42.5)).toEqual([-34, 0, -46]);
  });

  it('leads back to the run-up from either missed jump and around the gallery cabinets', () => {
    expect(route('across', -34, -6, -60)).toEqual([-51, -6, -48]);
    expect(route('across', -46, -3, -48)).toEqual([-37, 0, -48]);
    expect(route('across', -34, 0, -48)).toBeUndefined();
    expect(route('gallery', -20, -2, -69.5)).toEqual([-13, -5, -69.5]);
    expect(route('gallery', -13, -5, -69.5)).toEqual([-13, -5, -74]);
    expect(route('gallery', 0, -12, -76)).toEqual([3, -12, -72.5]);
    expect(route('gallery', 3, -12, -72.5)).toEqual([-12, -5, -72.5]);
    expect(route('gallery', -5, -8, -72.5)).toEqual([-12, -5, -72.5]);
    expect(route('gallery', -12, -5, -72.5)).toEqual([-19, -5, -77]);
    expect(route('gallery', -15, -5, -76)).toBeUndefined();
  });

  it('recovers the route after falling back off a completed crossing or the War Room landing', () => {
    expect(route('gallery', -34, -6, -59)).toEqual([-51, -6, -48]);
    expect(route('gallery', -34, 0, -48)).toEqual([-34, 0, -72]);
    expect(route('mess', 4, -12, -76)).toEqual([3, -12, -72.5]);
    expect(route('mess', -16, -5, -76)).toEqual([18, -5, -74.5]);
    expect(route('boss', 0, -5, -48, 'warRoom')).toEqual([0, 0, -58]);
  });

  it('distinguishes the kitchen from the gallery directly below it', () => {
    expect(route('mess', 17, -5, -74)).toEqual([24, -5, -74.5]);
    expect(route('mess', 34, 0, -74.5)).toEqual([35, 0, -74.5]);
    expect(route('mess', 35, 0, -74.5)).toEqual([35, 0, -71.6]);
    expect(route('mess', 35, 0, -71.6)).toEqual([22, 0, -71.6]);
    expect(route('mess', 22, 0, -71.6)).toEqual([22, 0, -69]);
    expect(route('mess', 39, 0, -72)).toEqual([50, 0, -71.6]);
    expect(route('mess', 50, 0, -71.6)).toEqual([50, 0, -69]);
    expect(route('arm', 25, 0, -51)).toEqual([24, 0, -42.5]);
    expect(route('arm', 27, 0, -42)).toEqual([44, 0, -42.5]);
    expect(route('arm', 44, 0, -42.5)).toEqual([44, 0, -40]);
  });

  it('supports opposite stair directions, the well, and the side entrance to the roof', () => {
    expect(route('climb', 0, -5, -48)).toEqual([0, 0, -58]);
    expect(route('climb', 6, 0, -32)).toEqual([-8.75, 0, -36]);
    expect(route('climb', -8.75, 3, -42)).toEqual([-8.75, 5, -48]);
    expect(route('climb', -8.75, 7, -52)).toEqual([-8.75, 10, -59]);
    expect(route('climb', 8.75, 3, -50)).toEqual([8.75, 5, -44]);
    expect(route('climb', 8.75, 7, -40)).toEqual([8.75, 10, -33]);
    expect(route('climb', 8.75, 10, -33)).toEqual([5.9, 10, -58.5]);
    expect(route('climb', 5.9, 10, -58.5)).toEqual([4.5, 10, -58.5]);
    expect(route('climb', 0, 10, -32)).toEqual([-5.9, 10, -32]);
    expect(route('climb', -5.9, 10, -32)).toEqual([-5.9, 10, -59]);
    expect(route('climb', -5.9, 10, -59)).toEqual([0, 10, -66]);
    expect(route('boss', 0, 10, -63, 'warRoom')).toBeUndefined();
    expect(route('boss', 0, 10, -63)).toEqual([0, 10, -66]);
    expect(route('boss', -1, 10, -69)).toEqual([-3.5, 10, -76]);
    expect(route('boss', -5, 10, -76)).toEqual([-12, 10, -76.4]);
    expect(route('boss', -13.7, 11, -73)).toEqual([-13.7, 14, -65]);
  });
});

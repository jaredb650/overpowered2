/**
 * Fear of the flamethrower (fireFear.ts): the numbers on their own, and the player table the morale tick reads.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIRE, Hoses, KEEP, burnWatchScale, fireFloor, fireGives, fireSightFear, isDetermined, keepOut, sightLoss } from './fireFear';
import { FEAR, moraleState } from './morale';

describe('fear of the flamethrower', () => {
  it('frightens a man who sees it, more inside the hose\'s reach, more again with thermite, and far less a determined one', () => {
    expect(fireSightFear(0, 5, false)).toBe(0);
    expect(fireSightFear(1, FIRE.sightRange + 1, false)).toBe(0);
    expect(fireSightFear(1, 20, false)).toBe(FIRE.seen);
    expect(fireSightFear(1, 8, false)).toBe(FIRE.close);
    expect(fireSightFear(2, 8, false)).toBeCloseTo(FIRE.close * FIRE.thermite);
    expect(fireSightFear(2, 8, true)).toBeCloseTo(FIRE.close * FIRE.thermite * FIRE.grit);
    // Up close it is as bad as rounds going past at full pressure, less than watching one man burn.
    expect(FIRE.close).toBeGreaterThanOrEqual(FEAR.underFire);
    expect(FIRE.close).toBeLessThan(FEAR.burning);
  });

  it('takes a man only as far as panicked by the sight alone: thermite lower, but breaking takes burning and dying', () => {
    let morale = 100;
    for (let t = 0; t < 120; t += 0.25) morale -= sightLoss(morale, fireSightFear(1, 8, false), 0.25, 1);
    expect(morale).toBeCloseTo(fireFloor(1));
    expect(moraleState(morale, 0)).toBe('panicked');
    let hot = 100;
    for (let t = 0; t < 120; t += 0.25) hot -= sightLoss(hot, fireSightFear(2, 8, false), 0.25, 2);
    expect(hot).toBeCloseTo(fireFloor(2));
    expect(fireFloor(2)).toBeLessThan(fireFloor(1));
    // Twelve seconds inside the reach takes a steady man to shaken (60); a determined one barely moves.
    let steady = 100;
    for (let t = 0; t < 12; t += 0.25) steady -= sightLoss(steady, fireSightFear(1, 8, false), 0.25, 1);
    expect(moraleState(steady, 0)).toBe('shaken');
    let grim = 100;
    for (let t = 0; t < 12; t += 0.25) grim -= sightLoss(grim, fireSightFear(1, 8, true), 0.25, 1);
    expect(moraleState(grim, 0)).toBe('steady');
  });

  it('leaders and the Veteran are the determined ones', () => {
    expect(isDetermined('veteran', false)).toBe(true);
    expect(isDetermined('rookie', true)).toBe(true);
    expect(isDetermined('rookie', false)).toBe(false);
    expect(isDetermined(null, false)).toBe(false);
  });

  it('stops a frightened man\'s order at the hose\'s line, along the line from the hose', () => {
    const hose = new THREE.Vector3(0, 0, 0);
    const out = new THREE.Vector3();
    expect(keepOut(hose, new THREE.Vector3(30, 0, 0), new THREE.Vector3(40, 0, 0), out)).toBe(false);
    expect(out.x).toBe(30);
    expect(keepOut(hose, new THREE.Vector3(5, 0, 0), new THREE.Vector3(40, 0, 0), out)).toBe(true);
    expect(out.x).toBeCloseTo(KEEP);
    expect(out.z).toBeCloseTo(0);
    // On top of the hose: pushed out on his own side.
    expect(keepOut(hose, new THREE.Vector3(0.1, 0, 0), new THREE.Vector3(0, 0, -20), out)).toBe(true);
    expect(Math.hypot(out.x, out.z)).toBeCloseTo(KEEP);
    expect(out.z).toBeLessThan(0);
  });

  it('makes giving up likelier and watching a thermite fire worse', () => {
    expect(fireGives(0)).toBe(0);
    expect(fireGives(2)).toBeGreaterThan(fireGives(1));
    expect(burnWatchScale(true)).toBe(FIRE.thermite);
    expect(burnWatchScale(false)).toBe(1);
  });

  it('reads who holds the hose: the host, with thermite or not, and a guest from its watcher', () => {
    const h = new Hoses();
    const host = new THREE.Vector3(1, 0, 2);
    h.refresh({ weapons: { current: 'smg', fitted: new Set() } }, host);
    expect(h.n).toBe(0);
    h.refresh({ weapons: { current: 'kiln', fitted: new Set(['kilnThermite']) } }, host);
    expect(h.n).toBe(1);
    expect(h.list[0]!.level).toBe(2);
    expect(h.thermite).toBe(true);
    const guestAt = new THREE.Vector3(30, 0, 0);
    const remotes = new Map([[1, { watcher: { held: true, holding: 'kiln', has: () => false }, char: { root: { position: guestAt } } }]]);
    h.refresh({ weapons: { current: 'smg' }, coop: { remotes } }, host);
    expect(h.n).toBe(1);
    expect(h.list[0]!.level).toBe(1);
    expect(h.facing(guestAt)?.level).toBe(1);
    expect(h.facing(host)).toBeNull();
    expect(h.nearest(new THREE.Vector3(32, 0, 0), KEEP)).toBe(h.list[0]);
  });
});

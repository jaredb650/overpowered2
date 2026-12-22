import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { MuzzleKind, MuzzlePattern } from '../../core/contracts';
import { moddedDef } from '../../weapons/mods';
import type { FxCore } from '../core';
import { muzzleFlash } from './muzzle';

function draw(kind: MuzzleKind, pattern?: MuzzlePattern, birth = 1) {
  const star = vi.fn();
  const petal = vi.fn();
  const ring = vi.fn();
  const begin = () => ({ add() {} });
  const core = {
    playerNow: birth, now: birth, birth,
    ctx: { render: { lights: { flash() {} } } },
    muzzle: { star, petal },
    muzzleRings: { add: ring },
    smoke: { begin, add() {} },
    streaks: { begin },
  } as unknown as FxCore;

  muzzleFlash(core, new THREE.Vector3(), new THREE.Vector3(0, 0, -1), kind, false, { pattern });
  return { petal, star, ring };
}

it('adds one short-barrel jet on either side of the muzzle and one ring in front', () => {
  const { petal, ring } = draw('carbineShort');

  // Two tongues down the shot (small, so the target stays in sight) and the two flank jets.
  expect(petal).toHaveBeenCalledTimes(4);
  expect(petal.mock.calls.slice(-2).map(args => [args[0], args[3]])).toEqual([[-0.02, -1], [0.02, 1]]);
  expect(ring).toHaveBeenCalledOnce();
  expect(ring.mock.calls[0]!.slice(0, 6).map(n => n || 0)).toEqual([0, 0, -0.035, 0, 0, -1]);
});

it('adds two staggered pairs of lateral jets to the Harrow with its brake fitted', () => {
  const def = moddedDef('harrow', new Set(['harrowBrake']));
  const plain = draw(def.muzzle).petal.mock.calls;
  const jets = draw(def.muzzle, def.muzzlePattern).petal.mock.calls.slice(plain.length);
  expect(jets.map(j => Math.sign(j[3]))).toEqual([-1, 1, -1, 1]);
  expect(jets[0]![9]).toBeLessThan(jets[2]![9]);
  expect(jets[0]![2]).toBeGreaterThan(jets[2]![2]);
});

it('keeps the conversion flash with a long barrel and silences its side jets with a suppressor', () => {
  const heavy = moddedDef('awl', new Set(['awl50', 'awlBarrel']));
  expect(heavy.muzzlePattern).toBe('awl50');
  const quiet = moddedDef('awl', new Set(['awl50', 'awlBarrel', 'awlCan']));
  expect(draw(quiet.muzzle, quiet.muzzlePattern).petal).not.toHaveBeenCalled();
  expect(draw('hypercomp', 'comp').petal.mock.calls.length).toBe(draw('hypercomp').petal.mock.calls.length);
});

it('gives a howitzer wider jets and a later, larger secondary pulse than an HMG', () => {
  const siege = draw('autocannon', 'howitzer');
  const sideReach = (burst: ReturnType<typeof draw>) =>
    Math.max(...burst.petal.mock.calls.filter(j => Math.abs(j[3]) > 0.8).map(j => j[7]));
  expect(sideReach(siege)).toBeGreaterThan(sideReach(draw('hmg')) * 1.5);
  const pulses = siege.star.mock.calls;
  expect(pulses.at(-1)![5]).toBeGreaterThan(pulses[0]![5]);
  expect(pulses.at(-1)![4]).toBeGreaterThan(draw('autocannon').star.mock.calls.at(-1)![4]);
});

it.each(['rotary', 'minigun'] as const)('rotates the three staggered %s jets between shots', kind => {
  const fan = (t: number) => draw(kind, undefined, t).petal.mock.calls.slice(-3);
  const first = fan(0);
  expect(first[0]![3]).toBeGreaterThan(0);
  expect(fan(0.07)[0]![3]).toBeLessThan(0);
  expect(first[0]![9]).toBeLessThan(first[1]![9]);
  expect(first[1]![9]).toBeLessThan(first[2]![9]);
});

it('places the Piledriver jets at each of the three recessed side ports', () => {
  const def = moddedDef('piledriver', new Set());
  const jets = draw(def.muzzle, def.muzzlePattern).petal.mock.calls.slice(-6);
  expect(jets.map(j => [j[0], j[2]])).toEqual([
    [-0.029, 0.058], [0.029, 0.058], [-0.029, 0.037], [0.029, 0.037], [-0.029, 0.016], [0.029, 0.016],
  ]);
});

/**
 * The katana's blow lands as its blade arrives (docs/proposals/katana-animation.md, decision 1): the row's `impact` share of
 * the swing, handed to the viewmodel, and the camera, the contact and the hidden blade at that moment, not on the click. The
 * numbers here are the plan's (0.28, 0.23, 0.29, the stab 0.31), set for these tests only: the real rows are tuned elsewhere.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MeleeSwing } from './data';
import { KATANA, MELEE } from './data';
import { SINK, sinkDepth } from './Melee';
import { makeRange, type Range } from '../testkit';
import type { Ctx } from '../../core/contracts';

let r: Range;
const FPS = 120;

/** What the viewmodel and the camera were told, frame by frame. */
const told = { swings: [] as [string, number, number][], contacts: [] as string[], sinks: [] as number[], kicks: [] as number[] };
let ray: boolean;

beforeAll(async () => {
  r = await makeRange();
  const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
  vm.swing = (move: string, seconds: number, impact = 0) => told.swings.push([move, seconds, impact]);
  vm.contact = (kind: string) => told.contacts.push(kind);
  vm.setSink = (m: number) => told.sinks.push(m);
  (r.ctx.camera as unknown as Record<string, unknown>).kick = () => told.kicks.push(r.ctx.time.elapsed);
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, {
    get: (t, k) => (k === 'raycastCharacter'
      ? (_c: unknown, eye: THREE.Vector3, dir: THREE.Vector3) => (ray ? { point: eye.clone().addScaledVector(dir, 2), region: 'chest', bone: 0 } : null)
      : Reflect.get(t, k)),
  }) as Ctx['gore'];
});

const saved = new Map<MeleeSwing, number | undefined>();
function setImpact(row: MeleeSwing, impact: number): void {
  if (!saved.has(row)) saved.set(row, row.impact);
  (row as { impact?: number }).impact = impact;
}

beforeEach(() => {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.velocity.set(0, 0, 0);
  r.weapons.give('sword');
  r.weapons.switchTo('sword');
  r.run(0.5);
  told.swings.length = told.contacts.length = told.sinks.length = told.kicks.length = 0;
  ray = true;
  const chain = MELEE.sword.chain;
  [0.28, 0.23, 0.29].forEach((x, i) => setImpact(chain[i]!, x));
  setImpact(KATANA.stab, 0.31);
});

afterEach(() => {
  for (const [row, impact] of saved) (row as { impact?: number }).impact = impact;
  saved.clear();
});

/**
 * Presses `action` and runs frame by frame until the body is struck: seconds of swing before the blow, counted from the end
 * of the frame the swing began on (its clock starts there).
 */
function untilStruck(hits: unknown[], action: 'fire' | 'aim' = 'fire', most = 0.5): number {
  r.input.simulate(action, true);
  let t = 0;
  for (let i = 0; i < most * FPS && hits.length === 0; i++) {
    r.run(1 / FPS, FPS);
    if (i === 0) r.input.simulate(action, false);
    if (i > 0) t += 1 / FPS;
  }
  return hits.length ? t : Infinity;
}

describe('the katana blow lands as the blade arrives', () => {
  it('passes each row\'s impact to the viewmodel and strikes at that share of the swing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    const t = untilStruck(d.hits);
    const row = MELEE.sword.chain[0]!;
    expect(told.swings[0]).toEqual([row.move, row.seconds, 0.28]);
    // The blow lands on the first frame at or past 0.28 of the swing's 0.25 s.
    expect(t).toBeGreaterThanOrEqual(0.28 * row.seconds);
    expect(t).toBeLessThanOrEqual(0.28 * row.seconds + 1 / FPS + 1e-9);
  });

  it('a stab lands at its own share', () => {
    const d = r.enemies.add(0, -(2.6 + 0.35));
    const t = untilStruck(d.hits, 'aim');
    expect(told.swings[0]![0]).toBe('stab');
    expect(told.swings[0]![2]).toBe(0.31);
    expect(t).toBeGreaterThanOrEqual(0.31 * KATANA.stab.seconds);
    expect(t).toBeLessThanOrEqual(0.31 * KATANA.stab.seconds + 1 / FPS + 1e-9);
  });

  it('with 0 it lands on the click, as it always did', () => {
    setImpact(MELEE.sword.chain[0]!, 0);
    const d = r.enemies.add(0, -(1.8 + 0.35));
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    r.input.simulate('fire', false);
    expect(d.hits.length).toBe(1);
    expect(told.swings[0]![2]).toBe(0);
  });

  it('the camera kicks and the blade is told of the contact when the blow lands, once a swing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    const start = r.ctx.time.elapsed;
    const t = untilStruck(d.hits);
    // The swing has no lean: its one kick is the blow's.
    expect(told.kicks).toHaveLength(1);
    // On the frame of the blow (the press frame plus `t`), not the click's.
    expect(told.kicks[0]! - start).toBeCloseTo(t + 1 / FPS, 6);
    expect(told.kicks[0]! - start).toBeGreaterThan(2 / FPS);
    r.run(0.3, FPS);
    expect(told.contacts).toEqual(['flesh']);
  });

  it('a wall within reach is a hard contact', () => {
    r.wall(-1.5, 0.3, 'concrete', 40, 2);
    r.player.position.set(40, 0, 0);
    r.player.eye.set(40, 1.6, 0);
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    r.input.simulate('fire', false);
    r.run(0.3, FPS);
    expect(told.contacts).toEqual(['hard']);
  });
});

describe('the blade hidden in a body', () => {
  it('goes in over SINK.rise, holds, and comes out by the end', () => {
    expect(sinkDepth(0.3, 0.08, 0.07, 0.19, 0.26)).toBe(0);
    expect(sinkDepth(0.3, 0.08, 0.08 + SINK.rise / 2, 0.19, 0.26)).toBeCloseTo(0.15, 6);
    expect(sinkDepth(0.3, 0.08, 0.15, 0.19, 0.26)).toBeCloseTo(0.3, 6);
    expect(sinkDepth(0.3, 0.08, 0.225, 0.19, 0.26)).toBeCloseTo(0.15, 6);
    expect(sinkDepth(0.3, 0.08, 0.26, 0.19, 0.26)).toBe(0);
    expect(sinkDepth(0, 0.08, 0.15, 0.19, 0.26)).toBe(0);
  });

  it('a stab into a living body hides 0.3 m, and gives it all back by the end of the move', () => {
    const d = r.enemies.add(0, -(2.6 + 0.35));
    untilStruck(d.hits, 'aim');
    r.run(0.5, FPS);
    expect(Math.max(...told.sinks)).toBeCloseTo(SINK.hit, 6);
    expect(told.sinks.at(-1)).toBe(0);
  });

  it('a stab that kills hides 0.45 m', () => {
    const d = r.enemies.add(0, -(2.6 + 0.35), 10);
    untilStruck(d.hits, 'aim');
    r.run(0.5, FPS);
    expect(Math.max(...told.sinks)).toBeCloseTo(SINK.kill, 6);
  });

  it('hides nothing when the blade\'s line on screen misses the body', () => {
    ray = false;
    const d = r.enemies.add(0, -(2.6 + 0.35));
    untilStruck(d.hits, 'aim');
    r.run(0.5, FPS);
    expect(d.hits.length).toBe(1);
    expect(told.sinks.filter(m => m > 0)).toHaveLength(0);
  });

  it('a slash hides nothing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    untilStruck(d.hits);
    r.run(0.5, FPS);
    expect(told.sinks.filter(m => m > 0)).toHaveLength(0);
  });
});

/** The Frame's sight as lines: every state it can take, that it gets there, and that the aim point is left alone. */
import { describe, expect, it } from 'vitest';
import type { ShoulderKind } from '../frame/loadout';
import { GLASS_NAMES, PilotSight } from '../frame/pilotSight';
import { SHOULDER_REGISTRY } from '../frame/shoulders/registry';
import { clampOn, LOCK, LOCKS, pose, STROKES, Strokes, type SightClock } from './sightShapes';

const DT = 1 / 60;
const clock = (over: Partial<SightClock> = {}): SightClock => (
  { time: 3.3, turn: 0.4, boot: 1, stagger: 0, burst: 0, missileX: NaN, missileY: NaN, ...over });
const KINDS = Object.keys(SHOULDER_REGISTRY) as ShoulderKind[];

/** A pilot holding `kind`, part way or with everything the weapon wants. */
function holding(kind: ShoulderKind, good: boolean): PilotSight {
  const g = new PilotSight();
  g.kind = kind;
  g.slot = 0;
  g.held = true;
  Object.assign(g.cue, { count: good ? 6 : 2, max: 6, level: good ? 1 : 0.4, range: 90, seconds: 3, good, live: good, word: 'X' });
  return g;
}

/** How near the stroke's straight line comes to the aim point. */
function reach(a: Float32Array, i: number): number {
  const [x1, y1, x2, y2] = a.subarray(i * 6, i * 6 + 4) as unknown as [number, number, number, number];
  const dx = x2 - x1, dy = y2 - y1, t = Math.min(1, Math.max(0, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x1 + dx * t, y1 + dy * t);
}

describe('the sight', () => {
  it('has a shape of its own for every shoulder weapon, real numbers in all of it, and none over the aim point', () => {
    const seen = new Set<string>();
    for (const kind of KINDS) {
      for (const good of [false, true]) {
        const s = new Strokes();
        pose(s, holding(kind, good), clock({ missileX: 40, missileY: -30 }));
        expect(s.to.every(Number.isFinite), kind).toBe(true);
        for (let i = 0; i < STROKES; i++) if (s.to[i * 6 + 5]! > 0) expect(reach(s.to, i), `${kind} stroke ${i}`).toBeGreaterThan(10);
        if (!good) seen.add(Array.from(s.to, n => Math.round(n)).join());
      }
    }
    expect(seen.size).toBe(KINDS.length);
  });

  it('moves from one shape to the next rather than jumping, and arrives', () => {
    const s = new Strokes(), g = new PilotSight();
    pose(s, g, clock());
    s.jump(0, STROKES, 0, 0, 1);
    for (let t = 0; t < 1; t += DT) s.step(DT);
    const idle = s.at.slice();
    pose(s, holding('pod6', false), clock());
    s.step(DT);
    const off = (a: Float32Array) => a.reduce((most, n, i) => Math.max(most, Math.abs(n - s.at[i]!)), 0);
    expect(off(idle)).toBeGreaterThan(0.5);
    expect(off(s.to)).toBeGreaterThan(20);
    for (let t = 0; t < 1; t += DT) s.step(DT);
    expect(off(s.to)).toBeLessThan(0.1);
  });

  it('holds together at 10 frames a second and stays calm when asked', () => {
    const s = new Strokes();
    pose(s, holding('storm', true), clock());
    for (let i = 0; i < 20; i++) s.step(0.1);
    expect(Math.max(...s.at.map((n, i) => Math.abs(n - s.to[i]!)))).toBeLessThan(0.1);
    const calm = new Strokes();
    clampOn(calm, 0, 0, 40);
    calm.jump(LOCK, LOCKS, 0, 0, 3);
    let last = Math.abs(calm.at[LOCK * 6]!);
    for (let i = 0; i < 60; i++) {
      calm.step(DT, true);
      const x = Math.abs(calm.at[LOCK * 6]!);
      expect(x).toBeLessThanOrEqual(last);
      last = x;
    }
    expect(last).toBeCloseTo(40, 0);
  });

  it('comes together with the start-up clock: nothing at the black, all of it once online', () => {
    const lit = (boot: number) => {
      const s = new Strokes();
      pose(s, new PilotSight(), clock({ boot }));
      let n = 0;
      for (let i = 0; i < STROKES; i++) if (s.to[i * 6 + 5]! > 0) n++;
      return n;
    };
    const steps = [0, 0.2, 0.3, 0.6, 1].map(lit);
    expect(steps[0]).toBe(0);
    expect(steps[4]).toBeGreaterThan(40);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]!);
  });

  it('has a name short enough for the glass for everything the Frame can fire', () => {
    for (const [name, word] of Object.values(GLASS_NAMES)) {
      expect(name.length).toBeLessThanOrEqual(14);
      expect(word.length).toBeLessThanOrEqual(7);
    }
  });
});

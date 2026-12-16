/** Retraining's skeleton: clean names, the stations in order, and a bot that ends every beat, from the top and from any station. */
import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../../input/bindings';
import { DRIVE_VEHICLE_ORDER } from '../../vehicles/drive/data';
import { CHAPTERS, COURSE } from '../meridian/course';
import { isFirstLaunch, markPlayed, markRetrainingSeen, SEEN_KEY } from '../../contracts/firstLaunch';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { validateMission } from '../validate';
import { SHACKS, TOWN, TOWN_HOUSES, TOWN_SUBJECTS } from '../../world/map/annex/plan';
import { RETRAINING } from './retraining';
import { RETRAINING_LINES } from './retraining.lines';

const FRAME = 1 / 30;

const ORDER = COURSE.map(d => d.id);

function playThrough(from?: string): string[] {
  const host = new FakeHost();
  const run = new MissionRunner(RETRAINING, host);
  const beats: string[] = [];
  run.start(from);
  for (let t = 0; t < 600 && run.state === 'running'; t += FRAME) {
    const beat = run.beat!;
    if (beats[beats.length - 1] !== beat.id) beats.push(beat.id);
    if (beat.id === 'after') break;
    run.signal('qualified');
    run.update(FRAME);
  }
  return beats;
}

describe('Retraining', () => {
  it('has no dangling names, and every line it says exists', () => {
    expect(validateMission(RETRAINING)).toEqual([]);
    const ids = new Set(RETRAINING_LINES.map(l => l.id));
    const said = JSON.stringify(RETRAINING.beats).match(/mission\.council\.meridian\.[\w.]+/g) ?? [];
    expect(said).toHaveLength(COURSE.length);
    expect(said).toHaveLength(ids.size - 2); // The exit and replacement lines are event-driven.
    for (const id of said) expect(ids.has(id), id).toBe(true);
  });

  it('plays its stations in order, each once, to the door', () => {
    expect(playThrough()).toEqual(ORDER);
  });

  it('starts cold at every checkpointed station', () => {
    const checkpoints = RETRAINING.beats.filter(b => b.checkpoint).map(b => b.id);
    expect(checkpoints).toEqual(ORDER);
    for (const [i, id] of checkpoints.entries()) {
      const host = new FakeHost();
      const run = new MissionRunner(RETRAINING, host);
      run.start(id);
      run.down();
      run.redeploy();
      expect(run.beat?.id).toBe(id);
      expect(run.beat?.checkpoint?.loadout).toEqual(COURSE[i]!.kit);
      expect(playThrough(id)).toEqual(ORDER.slice(i));
    }
  });

  it('covers each chapter and driveable, with a single drill per ID and real binding names', () => {
    expect([...new Set(COURSE.map(d => d.chapter))]).toEqual(CHAPTERS.map((_, i) => i));
    expect(new Set(ORDER).size).toBe(ORDER.length);
    expect(new Set(COURSE.flatMap(d => d.ride ?? []))).toEqual(new Set(DRIVE_VEHICLE_ORDER));
    for (const d of COURSE) {
      for (const [, action] of (d.instruction + d.tip).matchAll(/\{(\w+)\}/g)) expect(ACTIONS, d.id).toContain(action);
    }
  });

  it('places all 20 shantytown subjects inside town bounds and clear of buildings', () => {
    expect(TOWN_SUBJECTS).toHaveLength(20);
    for (const [sx, sz] of TOWN_SUBJECTS) {
      expect(sx).toBeGreaterThan(TOWN.x0);
      expect(sx).toBeLessThan(TOWN.x1);
      expect(sz).toBeGreaterThan(TOWN.z0);
      expect(sz).toBeLessThan(TOWN.z1);
      // Clear of central fountain at (TOWN.cx, TOWN.cz)
      expect(Math.hypot(sx - TOWN.cx, sz - TOWN.cz)).toBeGreaterThan(3.2);
      // Clear of every multi-piece shanty house
      for (const [hx, hz, hw, hd] of TOWN_HOUSES) {
        const inside = Math.abs(sx - hx) < hw / 2 + 0.5 && Math.abs(sz - hz) < hd / 2 + 0.5;
        expect(inside, `subject (${sx},${sz}) clips house (${hx},${hz})`).toBe(false);
      }
      // Clear of every shack
      for (const [kx, kz] of SHACKS) {
        expect(Math.hypot(sx - kx, sz - kz), `subject (${sx},${sz}) too close to shack (${kx},${kz})`).toBeGreaterThan(2.6);
      }
    }
  });
});

describe('first launch', () => {
  const fake = (keys: Record<string, string> = {}) => {
    const map = new Map(Object.entries(keys));
    return {
      get length() { return map.size; },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      map,
    };
  };

  it('is a first launch only with nothing a player writes', () => {
    expect(isFirstLaunch(fake())).toBe(true);
    expect(isFirstLaunch(fake({ op2_browser: '1', op2_coop_name: 'Ash', 'op2.lab.v1.dev': '{}', 'op2.cheats.v1': '{}' }))).toBe(true);
    expect(isFirstLaunch(fake({ 'op2_highscore.outpost': '900' }))).toBe(false);
    expect(isFirstLaunch(fake({ 'op2.settings.v1': '{}' }))).toBe(false);
    expect(isFirstLaunch(null)).toBe(false);
  });

  it('stops being one once played, or once Retraining is seen', () => {
    const a = fake();
    markPlayed(a);
    expect(isFirstLaunch(a)).toBe(false);
    const b = fake();
    markRetrainingSeen('crouch', b);
    expect(isFirstLaunch(b)).toBe(false);
    expect(JSON.parse(b.map.get(SEEN_KEY)!)).toEqual({ seen: true, finished: false, left: 'crouch' });
  });
});

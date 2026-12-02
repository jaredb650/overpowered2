import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { AudioSystem, LoopHandle, LoopOptions } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { lookup } from './catalog';
import { BURN_VOICE_CAP, BurnVoices, pickBurnTake, takesOf } from './burnVoices';

/** Voices that play for `seconds` of world time, as the engine's one-shots do. */
function engine() {
  let now = 0;
  const played: { id: string; variant: number; uid: number; until: number; stopped: boolean }[] = [];
  let speaker = -1;
  const audio = {
    startLoop(id: string, o: LoopOptions = {}): LoopHandle {
      const v = { id, variant: o.variant ?? -1, uid: speaker, until: now + 2, stopped: false };
      played.push(v);
      return {
        get alive() { return !v.stopped && now < v.until; },
        setVolume() {},
        setPitch() {},
        setPosition() {},
        stop() { v.stopped = true; },
      };
    },
  } as unknown as AudioSystem;
  return { audio, played, setNow: (t: number) => { now = t; }, setSpeaker: (uid: number) => { speaker = uid; } };
}

type Man = EnemyInstance & { downed?: boolean; burnCollapseAt?: number; burnt?: boolean };
let uids = 0;
function man(x: number, over: Partial<Man> = {}): Man {
  const position = new Vector3(x, 0, 0);
  return { uid: ++uids, id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, position, center: position, ...over } as unknown as Man;
}

function run(voices: BurnVoices, e: ReturnType<typeof engine>, men: Man[], from: number, seconds: number): number {
  let t = from;
  for (; t < from + seconds; t += 1 / 30) {
    e.setNow(t);
    voices.update(t, men, 0, 0, 0);
  }
  return t;
}

describe('burn voices', () => {
  it('has the owner\'s takes behind each id, human voices only', () => {
    expect(takesOf('burn_scream')).toBe(3);
    expect(takesOf('burn_moan')).toBe(4);
    expect(takesOf('burn_death')).toBe(3);
    expect(takesOf('burn_sob')).toBe(8);
    for (const id of ['burn_scream', 'burn_moan', 'burn_death', 'burn_sob']) {
      expect(lookup(id)!.kind).toBe('sample');
      expect(lookup(id)!.files!.every(f => f.startsWith('burn/'))).toBe(true);
    }
  });

  it('screams on fire with the dying takes rarer, only dying takes once burnt through, and sobs when burnt and down', () => {
    const counts: Record<string, number> = {};
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2000; i++) {
      const { id } = pickBurnTake('scream', false, null, -1, random);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts.burn_scream).toBeGreaterThan(counts.burn_moan!);
    expect(counts.burn_moan).toBeGreaterThan(counts.burn_death!);
    expect(counts.burn_death).toBeGreaterThan(150);
    expect(counts.burn_sob).toBeUndefined();
    for (let i = 0; i < 50; i++) expect(pickBurnTake('scream', true, null, -1).id).toBe('burn_death');
    for (let i = 0; i < 50; i++) expect(pickBurnTake('sob', false, null, -1).id).toBe('burn_sob');
    for (let i = 0; i < 50; i++) expect(pickBurnTake('death', false, null, -1).id).toBe('burn_death');
  });

  it('never gives a man the same take twice in a row', () => {
    let last = { id: null as string | null, take: -1 };
    for (let i = 0; i < 3000; i++) {
      const pick = pickBurnTake(i % 3 === 0 ? 'sob' : 'scream', i % 7 === 0, last.id, last.take);
      expect(pick.id === last.id && pick.take === last.take).toBe(false);
      expect(pick.take).toBeLessThan(takesOf(pick.id));
      last = pick;
    }
  });

  it('holds the burning squad to the nearest three, and gives a freed voice to the next nearest', () => {
    const e = engine();
    const voices = new BurnVoices(e.audio);
    const men = [30, 5, 12, 50, 8, 20].map(x => man(x, { burning: 10 }));
    run(voices, e, men, 0, 1);
    const heard = voices.heard();
    expect(heard).toHaveLength(BURN_VOICE_CAP);
    expect(heard.map(h => h.uid).sort()).toEqual([men[1]!.uid, men[2]!.uid, men[4]!.uid].sort());
    expect(heard.every(h => h.state === 'scream')).toBe(true);
    // The nearest one's fire goes out and he fights on: silent, and the next nearest burning man is heard in his place.
    men[1]!.burning = 0;
    run(voices, e, men, 1, 3);
    expect(voices.heard().map(h => h.uid)).not.toContain(men[1]!.uid);
    expect(voices.heard().map(h => h.uid)).toContain(men[5]!.uid);
  });

  it('keeps screaming take after take while he burns, varying them', () => {
    const e = engine();
    const voices = new BurnVoices(e.audio);
    const burning = man(4, { burning: 60 });
    run(voices, e, [burning], 0, 30);
    expect(e.played.length).toBeGreaterThan(8);
    for (let i = 1; i < e.played.length; i++) {
      const a = e.played[i - 1]!, b = e.played[i]!;
      expect(a.id === b.id && a.variant === b.variant).toBe(false);
    }
    expect(new Set(e.played.map(p => `${p.id}:${p.variant}`)).size).toBeGreaterThan(4);
  });

  it('sobs with gaps while a burnt man lies down, and dies on a dying take', () => {
    const e = engine();
    const voices = new BurnVoices(e.audio);
    const down = man(6, { burnt: true, downed: true });
    let t = run(voices, e, [down], 0, 20);
    expect(e.played.length).toBeGreaterThan(2);
    expect(e.played.every(p => p.id === 'burn_sob')).toBe(true);
    // Takes are 2 s here: gaps keep it under one take every 2 s.
    expect(e.played.length).toBeLessThan(20 / 2);
    down.alive = false;
    t = run(voices, e, [down], t, 0.2);
    expect(e.played.at(-1)!.id).toBe('burn_death');
    // The slot is his until it has played out, then free.
    expect(voices.heard()[0]!.state).toBe('death');
    run(voices, e, [], t, 3);
    expect(voices.heard()).toHaveLength(0);
  });

  it('is silent for a burnt man still fighting, a head shot off, zombies, machines and bosses', () => {
    const e = engine();
    const voices = new BurnVoices(e.audio);
    const fighting = man(3, { burnt: true });
    const husk = man(4, { id: 'husk', burning: 10 } as Partial<Man>);
    const drone = man(5, { id: 'drone', machine: true, burning: 10 } as Partial<Man>);
    const boss = man(6, { isBoss: true, burning: 10 });
    run(voices, e, [fighting, husk, drone, boss], 0, 5);
    expect(e.played).toHaveLength(0);

    const shot = man(3, { burning: 10 });
    let t = run(voices, e, [shot], 10, 1);
    const before = e.played.length;
    shot.alive = false;
    voices.killed(shot, true, false);
    t = run(voices, e, [], t, 1);
    expect(e.played.length).toBe(before);
  });

  it('counts a man made mortal by his wounds as out of the fight', () => {
    const e = engine();
    const voices = new BurnVoices(e.audio);
    const staggering = man(3, { burnt: true });
    expect(voices.stateOf(staggering)).toBe(null);
    voices.condition(staggering, 'mortal');
    expect(voices.stateOf(staggering)).toBe('sob');
  });
});

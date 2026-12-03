import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { AudioSystem, LoopHandle, LoopOptions } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { BURN_LEVEL, BURN_OVER_CHATTER, CHATTER_LEVEL, lookup } from './catalog';
import { attenuation } from './voices';
import { shoutFalloff } from '../ui/hud/voices';
import { trimFor } from './synth/render';
import { BURN_VOICE_CAP, BurnVoices, DOWN_WORDS_GAP, FIRE_WORDS_GAP, GUEST_LAST_WORDS_WAIT, pickBurnTake, takesOf } from './burnVoices';
import { burnSpeech, burnVoiceGate } from '../enemies/burnt';
import { DevFlags } from '../core/devflags';
import { mulberry32 } from '../core/math';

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

describe('burn voices: a burnt man\'s words', () => {
  /** The owner's takes as long as they are, so the shares come out as in the game. */
  const LENGTH: Record<string, number> = { burn_scream: 6.68, burn_moan: 2.85, burn_death: 4.66, burn_sob: 4.27 };
  const HOLD = 2.6;
  type Said = { uid: number; concept: string; at: number; until: number };
  function rig(seed = 7, speaks = true) {
    let now = 0;
    const takes: { id: string; uid: number; at: number; until: number; stopped: boolean }[] = [];
    let speaker = -1;
    const audio = {
      startLoop(id: string): LoopHandle {
        const v = { id, uid: speaker, at: now, until: now + LENGTH[id]!, stopped: false };
        takes.push(v);
        return {
          get alive() { return !v.stopped && now < v.until; },
          setVolume() {}, setPitch() {}, setPosition() {},
          stop() { v.stopped = true; v.until = Math.min(v.until, now); },
        };
      },
    } as unknown as AudioSystem;
    const voices = new BurnVoices(audio);
    voices.random = mulberry32(seed);
    const said: Said[] = [];
    // The host's comms and the chatter voices in one: a line said is a line the gate must admit.
    burnSpeech.say = speaks ? (concept, e) => {
      if (!burnVoiceGate.admit!(e, concept, HOLD)) return 0;
      said.push({ uid: e.uid, concept, at: now, until: now + HOLD });
      return HOLD;
    } : null;
    const step = (men: Man[], from: number, seconds: number, each?: (t: number) => void): number => {
      let t = from;
      for (; t < from + seconds; t += 1 / 30) {
        now = t;
        speaker = -1;
        voices.update(t, men, 0, 0, 0);
        each?.(t);
      }
      return t;
    };
    return { voices, takes, said, step, setSpeaker: (u: number) => { speaker = u; } };
  }
  afterEach(() => {
    burnSpeech.say = null;
    DevFlags.burnAudio = true;
  });

  /** One man's takes and lines in order: 'w' a line, 't' a take. */
  function sequence(r: ReturnType<typeof rig>, e: Man): { kind: 'w' | 't'; at: number; until: number }[] {
    const takes = r.takes.filter(t => t.uid === -1 || t.uid === e.uid).map(t => ({ kind: 't' as const, at: t.at, until: t.until }));
    const lines = r.said.filter(s => s.uid === e.uid).map(s => ({ kind: 'w' as const, at: s.at, until: s.until }));
    return [...takes, ...lines].sort((a, b) => a.at - b.at);
  }

  it('on fire, about 1 take in 5 is words, never two running, 6 s from the end of his last line', () => {
    const r = rig(11);
    const e = man(5, { burning: 9999 });
    r.step([e], 0, 3000);
    const seq = sequence(r, e);
    const words = seq.filter(s => s.kind === 'w').length;
    const share = words / seq.length;
    expect(share).toBeGreaterThan(0.17);
    expect(share).toBeLessThan(0.23);
    let lastWordsEnd = -Infinity;
    for (let i = 0; i < seq.length; i++) {
      if (seq[i]!.kind !== 'w') continue;
      expect(seq[i - 1]?.kind).not.toBe('w');
      expect(seq[i]!.at - lastWordsEnd).toBeGreaterThanOrEqual(FIRE_WORDS_GAP);
      lastWordsEnd = seq[i]!.until;
    }
    // Nothing plays over his words.
    for (const w of seq.filter(s => s.kind === 'w')) for (const t of seq.filter(s => s.kind === 't')) expect(t.until <= w.at + 0.13 || t.at >= w.until).toBe(true);
    expect(new Set(r.said.map(s => s.concept))).toEqual(new Set(['burnFire']));
  });

  it('burning with white phosphorus says burnWP, and burnt and down says burnDown about 1 sob in 4, 10 s apart', () => {
    const r = rig(5);
    const wp = man(4, { burning: 9999, burnKind: 'wp' } as Partial<Man>);
    r.step([wp], 0, 300);
    expect(r.said.length).toBeGreaterThan(5);
    expect(new Set(r.said.map(s => s.concept))).toEqual(new Set(['burnWP']));

    const d = rig(9);
    const down = man(4, { burnt: true, downed: true });
    d.step([down], 0, 4000);
    const seq = sequence(d, down);
    const share = seq.filter(s => s.kind === 'w').length / seq.length;
    expect(share).toBeGreaterThan(0.21);
    expect(share).toBeLessThan(0.29);
    let lastEnd = -Infinity;
    for (let i = 0; i < seq.length; i++) {
      if (seq[i]!.kind !== 'w') continue;
      expect(seq[i - 1]?.kind).not.toBe('w');
      expect(seq[i]!.at - lastEnd).toBeGreaterThanOrEqual(DOWN_WORDS_GAP);
      lastEnd = seq[i]!.until;
    }
    expect(new Set(d.said.map(s => s.concept))).toEqual(new Set(['burnDown']));
    expect(d.takes.every(t => t.id === 'burn_sob')).toBe(true);
  });

  it('dies on his last words about 1 time in 2, with no dying take under them', () => {
    const r = rig(21);
    let last = 0;
    let takesAtDeath = 0;
    let t = 0;
    for (let n = 0; n < 400; n++) {
      const e = man(3, { burning: 99 });
      t = r.step([e], t, 1);
      (e as { alive: boolean }).alive = false;
      const said = r.said.length;
      const before = r.takes.length;
      t = r.step([e], t, 6);
      const words = r.said.length > said && r.said.at(-1)!.concept === 'burnLast';
      if (words) last++;
      const deathTakes = r.takes.slice(before).filter(x => x.id === 'burn_death').length;
      if (words) expect(deathTakes).toBe(0);
      else takesAtDeath += deathTakes;
    }
    expect(last / 400).toBeGreaterThan(0.43);
    expect(last / 400).toBeLessThan(0.57);
    expect(takesAtDeath).toBe(400 - last);
  });

  it('never more than three voices, words or screams: the nearest three speak, and a fourth line is not admitted', () => {
    const r = rig(4);
    const men = [1, 2, 3, 4, 5, 6].map(x => man(x, { burning: 9999 }));
    let most = 0;
    r.step(men, 0, 300, () => { most = Math.max(most, r.voices.voices()); });
    expect(most).toBe(BURN_VOICE_CAP);
    expect(r.said.length).toBeGreaterThan(20);
    const nearest = new Set(men.slice(0, 3).map(m => m.uid));
    expect(r.said.every(s => nearest.has(s.uid))).toBe(true);
    // A line for the fourth man, from another screen's pick, is words on the feed only.
    expect(burnVoiceGate.admit!(men[4]!, 'burnFire', 2)).toBe(false);
  });

  it('on a guest the dying take waits a moment for the host\'s last words, and ?burnaudio=0 admits nothing', () => {
    const r = rig(2, false);
    r.voices.lastWordsWait = GUEST_LAST_WORDS_WAIT;
    const a = man(2, { burning: 99 });
    const b = man(3, { burning: 99 });
    let t = r.step([a, b], 0, 1);
    (a as { alive: boolean }).alive = false;
    (b as { alive: boolean }).alive = false;
    const before = r.takes.length;
    t = r.step([a, b], t, 0.2);
    expect(r.takes.length).toBe(before);
    // The host's words for a arrive through the chatter path.
    expect(burnVoiceGate.admit!(a, 'burnLast', 2)).toBe(true);
    t = r.step([a, b], t, 3);
    expect(r.takes.slice(before).filter(x => x.id === 'burn_death')).toHaveLength(1);
    expect(r.voices.spoken.burnLast).toBe(1);
    DevFlags.burnAudio = false;
    expect(burnVoiceGate.admit!(man(1, { burning: 9 }), 'burnFire', 2)).toBe(false);
  });
});

describe('burn voice level (2026-12-02: screams over the men\'s talk)', () => {
  const db = (a: number, b: number) => 20 * Math.log10(a / b);
  /** What the engine plays a take at, by the bank's loudness measure: its volume and trim times the take's own loudness. */
  const played = (id: string, loud: number) => lookup(id)!.volume * trimFor(loud) * loud;

  it('lands each take where the catalogue says, the screams about 4 dB over a soldier\'s line', () => {
    expect(played('burn_scream', 0.2713)).toBeCloseTo(BURN_LEVEL.burn_scream, 5);
    expect(played('burn_death', 0.2653)).toBeCloseTo(BURN_LEVEL.burn_death, 5);
    expect(db(BURN_LEVEL.burn_scream, CHATTER_LEVEL)).toBeCloseTo(BURN_OVER_CHATTER, 0);
    // Was 0.22: 3.3 dB under his talk at arm's length.
    expect(db(0.22, CHATTER_LEVEL)).toBeLessThan(-3);
  });

  it('is louder than his talk at every distance out to 25 m, and never quieter than 1 dB under it to 40 m', () => {
    const { near, far } = lookup('burn_scream')!;
    for (let d = 1; d <= 40; d++) {
      const scream = BURN_LEVEL.burn_scream * attenuation(d, near, far);
      const moan = BURN_LEVEL.burn_moan * attenuation(d, near, far);
      const talk = CHATTER_LEVEL * shoutFalloff(d);
      if (d <= 25) {
        expect(db(scream, talk)).toBeGreaterThan(2.9);
        expect(db(moan, talk)).toBeGreaterThan(2);
      } else expect(db(scream, talk)).toBeGreaterThan(-1);
    }
    // At 10 m it was 7.7 dB under (full only to 6 m, at 0.22).
    expect(db(0.22 * attenuation(10, 6, 75), CHATTER_LEVEL * shoutFalloff(10))).toBeLessThan(-7);
  });

  it('a burn survivor sobs about as loud as a soldier talks, close up', () => {
    expect(Math.abs(db(BURN_LEVEL.burn_sob, CHATTER_LEVEL))).toBeLessThan(1);
  });
});

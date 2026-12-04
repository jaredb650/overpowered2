/**
 * The Trommel's sound (weapons/trommelSound.ts): one dry round a round fired, each where it was due in its frame, the wet
 * round as the last of a burst, and other players' rounds spread back out (`RoundPacer`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayOptions } from '../core/contracts';
import type { ModId } from '../core/gameplay';
import { spindownOffset, SPINDOWN_LATEST, SPINDOWN_RUNDOWN } from '../audio/minigun';
import { lookup } from '../audio/catalog';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';
import { RoundPacer, ROUND_LEVEL_JITTER_DB, ROUND_PITCH_JITTER, TROMMEL_LAST, TROMMEL_ROUND, TrommelRounds } from './trommelSound';

interface Heard { id: string; at: number; pitch: number; volume: number }

let r: Range;
let heard: Heard[];
beforeEach(async () => {
  r = await makeRange();
  r.reset();
  heard = [];
  // Where each sound lands on the clock: the frame it was asked for in, plus its delay.
  vi.spyOn(r.ctx.audio, 'play').mockImplementation((id: string, o?: PlayOptions) => {
    heard.push({ id, at: r.ctx.time.realElapsed + (o?.delay ?? 0), pitch: o?.pitch ?? 1, volume: o?.volume ?? 1 });
  });
});
afterEach(() => vi.restoreAllMocks());

function draw(mod?: ModId): void {
  r.weapons.give('buzzsaw');
  if (mod) {
    r.weapons.grantMod(mod);
    expect(r.weapons.fitMod(mod, true)).toBe(true);
  }
  r.weapons.switchTo('buzzsaw');
  r.run(0.6);
  heard.length = 0;
}

/** Holds the trigger `seconds` at `fps`, lets go, and gives the gun a moment. Returns the dry rounds' times and the rest. */
function burst(seconds: number, fps: number): { rounds: Heard[]; last: Heard[] } {
  r.weapons.ammo('buzzsaw').mag = 120;
  r.input.simulate('fire', true);
  r.run(seconds, fps);
  r.input.simulate('fire', false);
  r.run(0.3, fps);
  return { rounds: heard.filter(h => h.id === TROMMEL_ROUND), last: heard.filter(h => h.id === TROMMEL_LAST) };
}

/** Gaps between rounds once the rate has climbed to full (the last `n`). */
function steadyGaps(rounds: Heard[], n: number): number[] {
  const tail = rounds.slice(-n - 1);
  return tail.slice(1).map((h, i) => h.at - tail[i]!.at);
}

describe('the Trommel, a round at a time', () => {
  for (const [label, fireRate] of [['25 a second', 1], ['66 a second', 2.64]] as const) {
    for (const fps of [30, 60, 144, 240]) {
      it(`plays every round at the gun's own spacing, ${label} at ${fps} fps`, () => {
        draw();
        r.weapons.modifiers.fireRate = fireRate;
        const { rounds } = burst(1.6, fps);
        const fired = WEAPONS.buzzsaw.magSize - r.weapons.ammo('buzzsaw').mag;
        // One dry round for every round fired, never a barrage loop.
        expect(rounds.length).toBe(fired);
        expect(heard.some(h => h.id === 'minigun_fire_loop' || h.id === 'minigun_fire')).toBe(false);
        // Even at full rate however many rounds share a frame (66 a second at 30 fps is two or three a frame).
        const interval = WEAPONS.buzzsaw.interval / fireRate;
        for (const gap of steadyGaps(rounds, 10)) expect(gap).toBeCloseTo(interval, 5);
        // And never out of order while the rate climbs.
        for (let i = 1; i < rounds.length; i++) expect(rounds[i]!.at).toBeGreaterThan(rounds[i - 1]!.at);
      });
    }
  }

  it('ends a burst on the wet round, in the next round\'s slot', () => {
    draw();
    const { rounds, last } = burst(1.2, 60);
    expect(last.length).toBe(1);
    const gap = last[0]!.at - rounds.at(-1)!.at;
    expect(gap).toBeCloseTo(WEAPONS.buzzsaw.interval, 4);
  });

  it('a spin with no round fired ends on no report', () => {
    draw();
    r.input.simulate('aim', true);
    r.run(1);
    r.input.simulate('aim', false);
    r.run(0.3);
    expect(heard.filter(h => h.id === TROMMEL_ROUND || h.id === TROMMEL_LAST)).toEqual([]);
  });

  it('varies each round a little, and the 12 mm rechamber pitches them all a step lower', () => {
    draw();
    const plain = burst(1.5, 60).rounds;
    r.reset();
    heard.length = 0;
    draw('trommel12');
    const heavy = burst(1.5, 60);
    const mean = (xs: Heard[]) => xs.reduce((s, h) => s + h.pitch, 0) / xs.length;
    for (const h of plain) {
      expect(Math.abs(h.pitch - 1)).toBeLessThanOrEqual(ROUND_PITCH_JITTER + 1e-9);
      expect(Math.abs(20 * Math.log10(h.volume))).toBeLessThanOrEqual(ROUND_LEVEL_JITTER_DB + 1e-9);
    }
    expect(new Set(plain.map(h => h.pitch)).size).toBeGreaterThan(plain.length / 2);
    const lp = WEAPONS.buzzsaw.loopPitch ?? 1;
    expect(lp).toBe(1);
    // trommel12's row has loopPitch 0.8: every round, and the last, times it.
    for (const h of [...heavy.rounds, ...heavy.last]) {
      expect(h.pitch).toBeGreaterThanOrEqual(0.8 * (1 - ROUND_PITCH_JITTER) - 1e-9);
      expect(h.pitch).toBeLessThanOrEqual(0.8 * (1 + ROUND_PITCH_JITTER) + 1e-9);
    }
    expect(mean(heavy.rounds) / mean(plain)).toBeCloseTo(0.8, 1);
  });
});

describe('on an audio clock that moves in chunks', () => {
  // The browser's clock steps in render chunks (10.7 ms here), and frames come a little uneven: the rounds must not follow either.
  for (const fps of [30, 60, 144, 240]) {
    for (const rate of [25, 66]) {
      it(`keeps ${rate} a second even at ${fps} fps`, () => {
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        const chunk = 512 / 48000;
        let truth = 3.0001;
        const raw = () => Math.floor(truth / chunk) * chunk;
        const at: number[] = [];
        const audio = { clock: raw, play: (_id: string, o?: PlayOptions) => { at.push(raw() + (o?.delay ?? 0)); } };
        const gun = new TrommelRounds(rnd);
        const interval = 1 / rate;
        let cooldown = 0;
        for (let f = 0; f < fps * 3; f++) {
          const dt = (1 / fps) * (1 + (rnd() * 2 - 1) * 0.04);
          truth += dt;
          if (cooldown > 0) cooldown -= dt;
          gun.frame(audio, dt, f === 0);
          while (cooldown <= 0) {
            gun.round(audio, cooldown);
            cooldown += interval;
          }
        }
        const gaps = at.slice(rate).map((t, i) => t - at[rate - 1 + i]!);
        for (const g of gaps) expect(Math.abs(g - interval)).toBeLessThan(0.0025);
        // Never in the past.
        for (const t of at) expect(t).toBeGreaterThanOrEqual(0);
      });
    }
  }
});

describe('the spin sounds', () => {
  it('are the owner\'s recordings on every rotary gun, the synth kept as their fallback', () => {
    for (const id of ['minigun_spinup', 'minigun_spin_loop', 'minigun_spindown']) {
      const def = lookup(id)!;
      expect(def.kind).toBe('sample');
      expect(def.file).toBe(`guns/${id}.mp3`);
      expect(lookup(def.fallback!)?.kind).toBe('synth');
    }
    expect(lookup('minigun_spin_loop')!.loop).toBe(true);
    // One gain for the three, so they keep the balance they were recorded at.
    expect(new Set(['minigun_spinup', 'minigun_spin_loop', 'minigun_spindown'].map(id => lookup(id)!.volume)).size).toBe(1);
    // The other rotary guns keep their barrage.
    expect(lookup('minigun_fire_loop')!.kind).toBe('synth');
    expect(lookup('minigun_fire')!.kind).toBe('synth');
  });

  it('starts the run-down where the file turns at the speed the barrels were let go at', () => {
    expect(spindownOffset(1)).toBe(0);
    expect(spindownOffset(0.5)).toBeCloseTo(SPINDOWN_RUNDOWN / 2, 6);
    expect(spindownOffset(0.5)).toBeCloseTo(0.915, 2);
    expect(spindownOffset(0)).toBe(SPINDOWN_LATEST);
    expect(spindownOffset(1.2)).toBe(0);
  });

  it('runs down from part way when the Trommel is let go part way up', () => {
    draw();
    r.input.simulate('fire', true);
    r.run(0.35);
    // 0.35 s of a 0.7 s spin-up: half way.
    const spin = r.weapons.charge;
    expect(spin).toBeCloseTo(0.5, 1);
    r.input.simulate('fire', false);
    const asked: PlayOptions[] = [];
    vi.mocked(r.ctx.audio.play).mockImplementation((id: string, o?: PlayOptions) => {
      if (id === 'minigun_spindown') asked.push({ ...o });
    });
    r.run(0.05);
    expect(asked.length).toBe(1);
    expect(asked[0]!.offset).toBeCloseTo(spindownOffset(spin), 1);
    expect(asked[0]!.offset).toBeGreaterThan(0.8);
  });
});

describe('another player\'s Trommel', () => {
  it('spreads rounds that arrive in clumps back out to their rate', () => {
    const pacer = new RoundPacer(() => 0.5);
    const at: number[] = [];
    // 25 a second, arriving three at a time every 0.12 s (a lossy link), for two seconds.
    for (let k = 0; k < 17; k++) {
      const now = k * 0.12;
      for (let j = 0; j < 3; j++) at.push(now + pacer.arrive(now, 0.04));
    }
    const gaps = at.slice(12).map((t, i) => t - at[11 + i]!);
    const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
    expect(mean).toBeGreaterThan(0.034);
    expect(mean).toBeLessThan(0.046);
    // No two land together, as a clump would, and none waits much past the clump after it.
    for (const g of gaps) expect(g).toBeGreaterThan(0.02);
    for (let i = 0; i < at.length; i++) expect(at[i]! - Math.floor(i / 3) * 0.12).toBeLessThanOrEqual(0.15 + 1e-9);
  });

  it('plays them evenly when they come one a frame, and the wet round after the last', () => {
    const pacer = new RoundPacer(() => 0.5);
    const at: number[] = [];
    const ids: string[] = [];
    const audio = { play: (id: string, o?: PlayOptions) => { ids.push(id); at.push(now + (o?.delay ?? 0)); } };
    let now = 0;
    for (let k = 0; k < 50; k++) {
      now = k * 0.04;
      pacer.round(audio, k, 0.04, now, 0.04, 1, 0.65, new (class { x = 0; y = 0; z = 0 })() as never);
    }
    for (const g of at.slice(10).map((t, i) => t - at[9 + i]!)) expect(g).toBeCloseTo(0.04, 2);
    now += 0.04;
    pacer.last(audio, 50, 0.04, now, 1, 0.65, new (class { x = 0; y = 0; z = 0 })() as never);
    expect(ids.at(-1)).toBe(TROMMEL_LAST);
    expect(at.at(-1)!).toBeGreaterThanOrEqual(at.at(-2)!);
  });
});

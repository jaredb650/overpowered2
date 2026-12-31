/**
 * How the Trommel (`WEAPONS.buzzsaw`, key 8) sounds since 2026-12-04: the owner's recordings, one dry round for every round
 * the gun fires, at its real rate, and the wet round with its tail as the last of a burst. No barrage loop. The spin under it
 * is the shared `minigun_*` set (audio/minigun.ts). `?slot8=old` (the old Buzzsaw) keeps the synth barrage.
 *
 * Several rounds can leave in one frame (25 to 66 a second, at 30 to 240 fps). Each is placed on the audio clock where it was
 * due: the gun runs a frame behind (`lag`), so a round due `d` seconds into this frame (cooldown `-d` from the frame's end)
 * plays `lag - d` from now, and the gaps between rounds stay the gun's own. `lag` holds the longest recent frame and lets go
 * of it slowly, so one long frame does not bunch the rounds of the next. The audio clock moves in render chunks (about 10 ms
 * on Linux), not with the frame, so a round is placed on a smoothed copy of it (`AudioTime`), with `MARGIN` to spare.
 *
 * Other players' Trommels (weapons/watch.ts) get their rounds over the network in clumps: `RoundPacer` spreads them back out
 * at the rate they arrive at, a few hundredths of a second behind.
 */
import type { PlayOptions } from '../core/contracts';
import type * as THREE from 'three';

export const TROMMEL_ROUND = 'trommel_shot';
export const TROMMEL_LAST = 'trommel_shot_last';
/** The twin's second cluster is heard this much lower than the first, so the two read as two guns and not one twice as fast. */
export const TWIN_PITCH = 0.94;
/** Metres between the twin's two clusters (the model's, viewmodels/models/trommel.ts). */
export const TWIN_SPACING = 0.16;
/** Each round's own pitch (share either way, times the row's `loopPitch`) and level (dB either way). */
export const ROUND_PITCH_JITTER = 0.03;
export const ROUND_LEVEL_JITTER_DB = 1.5;
/** Share of `lag` kept each frame once frames are shorter again, and the most it is ever held at, seconds. */
const LAG_HOLD = 0.99;
const LAG_MAX = 0.1;

interface Player {
  play(id: string, options?: PlayOptions): void;
  clock?(): number;
}

/** Seconds the rounds are placed past the smoothed clock, so one that lands at a chunk's edge is never late. */
const MARGIN = 0.012;
/** Share of the gap to the real clock the smoothed one closes each frame, and the gap past which it jumps to it. */
const PULL = 0.05;
const RESYNC = 0.05;

/**
 * The audio clock as the frames see it: advanced by each frame's length and pulled a little toward the real clock, so the
 * rounds of one frame and the next keep their spacing however the clock steps between them. Negative: no clock.
 */
export class AudioTime {
  /** The smoothed time of this frame, and the real clock as last read. */
  now = -1;
  raw = -1;

  /** Once a frame. `fresh`: start again from the real clock. */
  sync(dt: number, raw: number, fresh = false): void {
    this.raw = raw;
    if (raw < 0) {
      this.now = -1;
      return;
    }
    const predicted = this.now + dt;
    this.now = fresh || this.now < 0 || Math.abs(raw - predicted) > RESYNC ? raw : predicted + (raw - predicted) * PULL;
  }

  /** Seconds from the real clock to `at` on the smoothed one, with the margin. Without a clock, `at` is seconds from now. */
  delay(at: number): number {
    return this.raw < 0 ? Math.max(0, at) : Math.max(0, this.now + at + MARGIN - this.raw);
  }
}

/** One round's voice: its pitch from the row (`loopPitch`, the 12 mm rechamber's 0.8), its level, when, where. */
function voice(o: PlayOptions, random: () => number, loopPitch: number, volume: number, delay: number, position?: THREE.Vector3): PlayOptions {
  o.pitch = loopPitch * (1 + (random() * 2 - 1) * ROUND_PITCH_JITTER);
  o.volume = volume * 10 ** (((random() * 2 - 1) * ROUND_LEVEL_JITTER_DB) / 20);
  // The jitter is this file's own: the catalog's would stack on it.
  o.pitchJitter = 0;
  o.delay = delay > 0 ? delay : undefined;
  o.position = position;
  return o;
}

/** The player's own Trommel. */
export class TrommelRounds {
  private lag = 0;
  private readonly o: PlayOptions = {};
  private readonly time = new AudioTime();

  constructor(private readonly random: () => number = Math.random) {}

  /** Once a frame the barrels may fire in, before its rounds. `fresh`: no round came last frame (a burst starts). */
  frame(audio: Player, dt: number, fresh: boolean): void {
    const d = Math.min(LAG_MAX, Math.max(0, dt));
    this.lag = fresh ? d : Math.max(d, this.lag * LAG_HOLD);
    this.time.sync(dt, audio.clock?.() ?? -1, fresh);
  }

  /** Seconds from now a round plays at, `due` seconds from the end of this frame (the slot's cooldown: 0 or less in it). */
  delay(due: number): number {
    return this.time.delay(this.lag + due);
  }

  /** A round left the gun, `due` as `delay` takes it. */
  round(audio: Player, due: number, loopPitch = 1): void {
    audio.play(TROMMEL_ROUND, voice(this.o, this.random, loopPitch, 1, this.delay(due)));
  }

  /**
   * The burst is over: the wet round, in the next round's slot (`next`: the slot's cooldown, seconds to the round that would
   * have come, at most one interval; 0 or less when it was due in this frame), so it lands in the rhythm.
   */
  last(audio: Player, next: number, loopPitch = 1): void {
    // A frame on from the last round's: placed from the real clock now, as far past it as the rounds were.
    const raw = audio.clock?.() ?? -1;
    const o = voice(this.o, this.random, loopPitch, 1, Math.max(0, this.lag + next + (raw < 0 ? 0 : MARGIN)));
    o.volume = 1;
    audio.play(TROMMEL_LAST, o);
  }
}

/** Seconds without a round that end a burst, the window the rate is read over, and the buffer the pacer keeps ahead. */
const BURST_GAP = 0.3;
const RATE_WINDOW = 0.5;
const AHEAD = 0.06;
const MAX_AHEAD = 0.15;
/** Room for the window at 160 a second: the twin, both rate mods and every fire-rate perk. */
const ARRIVALS = 96;

/** Another player's Trommel: rounds as they arrive (`arrive`), played back evenly at the rate they come in. */
export class RoundPacer {
  /** Clock time the next round's slot opens, on the caller's clock (seconds). */
  private next = 0;
  private lastAt = -Infinity;
  private readonly arrivals = new Float64Array(ARRIVALS);
  private count = 0;
  private head = 0;
  private readonly o: PlayOptions = {};
  private readonly time = new AudioTime();
  private frameNo = -1;

  constructor(private readonly random: () => number = Math.random) {}

  /**
   * The clock the rounds are paced on: the audio clock smoothed (`AudioTime`), or `now` (seconds, any clock that runs with
   * real time) without one. Once a frame (`frame`, its number; `dt`, its real length).
   */
  private clock(audio: Player, frame: number, dt: number, now: number): number {
    if (frame !== this.frameNo) {
      this.frameNo = frame;
      this.time.sync(dt, audio.clock?.() ?? -1);
    }
    return this.time.now < 0 ? now : this.time.now;
  }

  /** A round of theirs arrived this frame: played from `at`, at `volume`. */
  round(audio: Player, frame: number, dt: number, now: number, rowGap: number, loopPitch: number, volume: number, at: THREE.Vector3): void {
    const t = this.clock(audio, frame, dt, now);
    audio.play(TROMMEL_ROUND, voice(this.o, this.random, loopPitch, volume, this.time.delay(this.arrive(t, rowGap)), at));
  }

  /** Their burst ended: the wet round in the slot after their last. */
  last(audio: Player, frame: number, dt: number, now: number, loopPitch: number, volume: number, at: THREE.Vector3): void {
    const t = this.clock(audio, frame, dt, now);
    const o = voice(this.o, this.random, loopPitch, volume, this.time.delay(this.lastDelay(t)), at);
    o.volume = volume;
    audio.play(TROMMEL_LAST, o);
    this.lastAt = -Infinity;
  }

  /** True while their rounds keep coming (within `BURST_GAP` of the last). */
  firing(now: number): boolean {
    return now - this.lastAt <= BURST_GAP;
  }

  /**
   * A round of theirs arrived at `now`; `rowGap` is their row's interval, the guess before the rate is known. Returns the
   * seconds from now to play it.
   */
  arrive(now: number, rowGap: number): number {
    if (!this.firing(now)) {
      this.count = 0;
      this.next = now;
    }
    this.lastAt = now;
    this.arrivals[this.head] = now;
    this.head = (this.head + 1) % ARRIVALS;
    this.count = Math.min(ARRIVALS, this.count + 1);
    let at = Math.max(this.next, now);
    if (at - now > MAX_AHEAD) at = now + MAX_AHEAD;
    // Held a little ahead of what has arrived, so a late packet still finds its slot: the gap stretches while behind, and
    // shrinks while too far ahead.
    const ahead = at - now;
    const steer = Math.min(1.25, Math.max(0.8, 1 + (0.5 * (AHEAD - ahead)) / AHEAD));
    this.next = at + this.gap(now, rowGap) * steer;
    return ahead;
  }

  /** Seconds from now to the slot after their last round: where the wet round goes when the burst ends. */
  lastDelay(now: number): number {
    return Math.min(MAX_AHEAD, Math.max(0, this.next - now));
  }

  /** Spacing of the rounds that came in the last `RATE_WINDOW`, or the row's while there are too few to read. */
  private gap(now: number, rowGap: number): number {
    let first = now;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const a = this.arrivals[(this.head - 1 - i + ARRIVALS) % ARRIVALS]!;
      if (now - a > RATE_WINDOW) break;
      first = a;
      n++;
    }
    if (n < 4 || now - first < 0.1) return rowGap;
    return Math.min(0.12, Math.max(1 / 90, (now - first) / (n - 1)));
  }
}

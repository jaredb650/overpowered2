/**
 * The sound of things burning (gore overhaul 2, stage 3e): the owner's recorded loops round white phosphorus, napalm,
 * ordinary fire and burning flesh. Whatever burns says so every frame it does (`AudioSystem.fireBed`): a white phosphorus
 * cloud, a cluster of burning ground, a burning shack, a body alight or smouldering. This keeps the nearest few of each
 * kind sounding and lets the rest be, so a carpet of napalm over a dozen men is three fires and three bodies, not a wall.
 *
 * - Each kind has its own cap (`BEDS`); a source is ranked by its level over its distance, and one already sounding is
 *   ranked a little higher so two fires at about the same range do not trade places every scan.
 * - Two sources of a kind closer than its `merge` are one sound: a man burning inside a phosphorus cloud is heard as the
 *   cloud, so nothing plays twice in the same place.
 * - A source not reported for `HOLD` seconds of world time has gone out, and its loop fades away. Pausing stops the world
 *   clock too, so a pause does not put the fires out.
 * - Fading with distance is the catalogue's (`near`, `far` of each loop).
 */
import { Vector3 } from 'three';
import type { FireBedKind, LoopHandle, LoopOptions } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { DEAD_HANDLE } from './voices';

export interface BedSpec {
  /** The loop's catalogue id. */
  readonly id: string;
  /** How many of this kind sound at once. */
  readonly cap: number;
  /** Metres within which two sources of this kind are one sound. */
  readonly merge: number;
  /** Metres past which a source is not heard at all: the loop's own `far`. */
  readonly far: number;
  /** Full level inside this, for the ranking: the loop's `near`. */
  readonly near: number;
}

export const BEDS: Readonly<Record<FireBedKind, BedSpec>> = {
  wp: { id: 'wp_sizzle_loop', cap: 2, merge: 4, far: 60, near: 6 },
  napalm: { id: 'napalm_burning_loop', cap: 2, merge: 3.5, far: 60, near: 5 },
  fire: { id: 'fire_burning_loop', cap: 2, merge: 3.5, far: 55, near: 5 },
  flesh: { id: 'flesh_burning_loop', cap: 3, merge: 1.2, far: 30, near: 3 },
};

export const BED_KINDS: readonly FireBedKind[] = ['wp', 'napalm', 'fire', 'flesh'];

/** World seconds without a report after which a source has gone out. */
export const HOLD = 0.3;
/** World seconds between choosing who is heard. */
const SCAN = 0.2;
/** Sources of one kind tracked at once; past it a new one is not heard until one goes out. */
const MAX_SOURCES = 64;
/** A source already sounding ranks this much higher. */
const KEEP = 1.5;
const FADE_IN = 0.6;
const FADE_OUT = 0.8;
/** Seconds over which a loop's level follows its source's. */
const LEVEL_GLIDE = 0.3;

/** What the beds need of the audio engine. */
export interface BedAudio {
  startLoop(id: string, options?: LoopOptions): LoopHandle;
}

interface Source {
  key: object | null;
  x: number;
  y: number;
  z: number;
  level: number;
  seenAt: number;
  score: number;
  /** Its loop, while it is one of the heard. */
  handle: LoopHandle;
  /** The level last given to its loop. */
  sent: number;
  /** Chosen on this scan. */
  chosen: boolean;
}

const newSource = (): Source => ({ key: null, x: 0, y: 0, z: 0, level: 0, seenAt: 0, score: 0, handle: DEAD_HANDLE, sent: -1, chosen: false });

class Bed {
  readonly by = new Map<object, Source>();
  readonly live: Source[] = [];
  private readonly free: Source[] = Array.from({ length: MAX_SOURCES }, newSource);
  private readonly order: Source[] = [];
  private readonly at = new Vector3();

  constructor(readonly kind: FireBedKind, readonly spec: BedSpec) {}

  report(key: object, x: number, y: number, z: number, level: number, now: number): void {
    let s = this.by.get(key);
    if (!s) {
      s = this.free.pop();
      if (!s) return;
      s.key = key;
      s.handle = DEAD_HANDLE;
      s.sent = -1;
      this.by.set(key, s);
      this.live.push(s);
    }
    s.x = x;
    s.y = y;
    s.z = z;
    s.level = level;
    s.seenAt = now;
  }

  /** Who is heard now: out-of-date sources go, then the nearest of the rest, merged, up to the cap. */
  scan(audio: BedAudio, lx: number, ly: number, lz: number, now: number): void {
    const { spec, live, order } = this;
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i]!;
      if (now - s.seenAt <= HOLD && s.level > 0.001) continue;
      this.release(s, i);
    }
    order.length = 0;
    const far2 = spec.far * spec.far;
    for (const s of live) {
      s.chosen = false;
      const dx = s.x - lx, dy = s.y - ly, dz = s.z - lz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= far2) {
        s.score = 0;
        continue;
      }
      s.score = (s.level / Math.max(spec.near, Math.sqrt(d2))) * (s.handle.alive ? KEEP : 1);
      order.push(s);
    }
    order.sort((a, b) => b.score - a.score);
    let picked = 0;
    const merge2 = spec.merge * spec.merge;
    for (let i = 0; i < order.length && picked < spec.cap; i++) {
      const s = order[i]!;
      let near = false;
      for (let j = 0; j < i; j++) {
        const o = order[j]!;
        if (!o.chosen) continue;
        const dx = s.x - o.x, dy = s.y - o.y, dz = s.z - o.z;
        if (dx * dx + dy * dy + dz * dz < merge2) {
          near = true;
          break;
        }
      }
      if (near) continue;
      s.chosen = true;
      picked++;
    }
    for (const s of live) {
      if (!s.chosen) {
        if (s.handle.alive) s.handle.stop(FADE_OUT);
        s.handle = DEAD_HANDLE;
        continue;
      }
      // Not started yet, or the sound had not loaded when it was: (again) now.
      if (!s.handle.alive) {
        s.handle = audio.startLoop(spec.id, { position: this.at.set(s.x, s.y, s.z), volume: s.level, fadeIn: FADE_IN, variant: (Math.random() * 8) | 0 });
        s.sent = s.level;
      }
    }
  }

  /** Every frame: each heard loop follows its source. */
  follow(): void {
    for (const s of this.live) {
      if (!s.chosen || !s.handle.alive) continue;
      s.handle.setPosition(this.at.set(s.x, s.y, s.z));
      if (Math.abs(s.level - s.sent) > 0.02) {
        s.sent = s.level;
        s.handle.setVolume(s.level, LEVEL_GLIDE);
      }
    }
  }

  private release(s: Source, index: number): void {
    if (s.handle.alive) s.handle.stop(FADE_OUT);
    s.handle = DEAD_HANDLE;
    if (s.key) this.by.delete(s.key);
    s.key = null;
    s.chosen = false;
    this.live.splice(index, 1);
    this.free.push(s);
  }

  /** Everything goes: the run ended, or the engine stopped every loop itself. */
  clear(fade: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i]!;
      if (fade >= 0 && s.handle.alive) s.handle.stop(fade);
      s.handle = DEAD_HANDLE;
      this.release(s, i);
    }
  }

  /** How many are heard, for the checks. */
  get heard(): number {
    let n = 0;
    for (const s of this.live) if (s.chosen && s.handle.alive) n++;
    return n;
  }
}

export class FireBeds {
  private readonly beds: Record<FireBedKind, Bed> = {
    wp: new Bed('wp', BEDS.wp), napalm: new Bed('napalm', BEDS.napalm), fire: new Bed('fire', BEDS.fire), flesh: new Bed('flesh', BEDS.flesh),
  };
  private now = 0;
  private scanIn = 0;

  constructor(private readonly audio: BedAudio) {}

  report(kind: FireBedKind, key: object, x: number, y: number, z: number, level: number): void {
    if (!DevFlags.burnAudio || !(level > 0) || !Number.isFinite(x + y + z + level)) return;
    this.beds[kind].report(key, x, y, z, Math.min(1, level), this.now);
  }

  /** `now` is world time (it stops in a pause), `lx..lz` the listener. */
  update(now: number, lx: number, ly: number, lz: number): void {
    const dt = now - this.now;
    this.now = now;
    this.scanIn -= dt;
    if (this.scanIn <= 0 || dt < 0) {
      this.scanIn = SCAN;
      for (const kind of BED_KINDS) this.beds[kind].scan(this.audio, lx, ly, lz, now);
    }
    for (const kind of BED_KINDS) this.beds[kind].follow();
  }

  /** Everything stops: `fade` seconds, or -1 when the engine has already stopped every loop. */
  reset(fade = 0.3): void {
    for (const kind of BED_KINDS) this.beds[kind].clear(fade);
    this.scanIn = 0;
  }

  /** Sources of a kind burning now, and how many of them are heard. */
  stats(kind: FireBedKind): { sources: number; heard: number } {
    const bed = this.beds[kind];
    return { sources: bed.live.length, heard: bed.heard };
  }

  /** The heard sources of a kind, for the checks: where each is and its level. */
  heardOf(kind: FireBedKind): { x: number; y: number; z: number; level: number }[] {
    return this.beds[kind].live.filter(s => s.chosen && s.handle.alive).map(s => ({ x: s.x, y: s.y, z: s.z, level: s.level }));
  }
}

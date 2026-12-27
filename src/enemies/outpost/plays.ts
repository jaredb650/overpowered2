/**
 * What a squad has tried and how it went (docs/proposals/soldier-ai-2.md section 5). A squad calls a play, sees it through, and it ends one
 * of three ways: it worked, it came to nothing, or it cost them somebody. One that cost them somebody is off the table for the rest of
 * that fight on that ground, and the leader says so. So holding a doorway and dropping two men there never gets you a third through it.
 *
 * Ground is remembered by the whole side (`BadGround`): where two men have just died, nobody walks if there is any other way.
 *
 * Arithmetic only, so it can be tested without a fight.
 */
import type { ActionId } from './planner';

export type Outcome = 'worked' | 'stalled' | 'cost';

/** The plays that send men at the enemy. The rest (holding, searching, pulling back) are never crossed off: they always have those. */
export const RISKY: ReadonlySet<ActionId> = new Set<ActionId>(['flank', 'cutOff', 'breach', 'rush', 'bait', 'flush', 'frag', 'flash']);

/** Metres and seconds a lesson holds for: the same enemy, much the same place. */
const SAME_GROUND = 17;
const CROSSED_OFF = 75;
const STALE = 25;
const KEPT = 8;

interface Tried {
  play: ActionId;
  x: number;
  z: number;
  at: number;
  how: Outcome;
}

export class PlayBook {
  private readonly tried: Tried[] = [];
  private play: ActionId | null = null;
  private x = 0;
  private z = 0;
  private losses = 0;
  /** The last play that cost somebody, until the leader has said something about it. */
  lesson: ActionId | null = null;

  clear(): void {
    this.tried.length = 0;
    this.play = this.lesson = null;
    this.losses = 0;
  }

  /** The play being run. */
  get running(): ActionId | null {
    return this.play;
  }

  begin(play: ActionId, x: number, z: number): void {
    this.play = play;
    this.x = x;
    this.z = z;
    this.losses = 0;
  }

  /** A man went down while it ran. */
  loss(): void {
    this.losses++;
  }

  /** It is over: how it went. Null when nothing was running. */
  end(done: boolean, now: number): Outcome | null {
    const { play } = this;
    if (!play) return null;
    this.play = null;
    const how: Outcome = this.losses > 0 && RISKY.has(play) ? 'cost' : done ? 'worked' : 'stalled';
    if (how === 'cost') this.lesson = play;
    if (RISKY.has(play)) this.tried.push({ play, x: this.x, z: this.z, at: now, how });
    if (this.tried.length > KEPT) this.tried.shift();
    return how;
  }

  /** What going again costs, over its usual price: 1 for something new, more for what came to nothing, Infinity for what cost them a man. */
  price(play: ActionId, x: number, z: number, now: number): number {
    let mul = 1;
    for (const t of this.tried) {
      if (t.play !== play || Math.hypot(t.x - x, t.z - z) > SAME_GROUND) continue;
      if (t.how === 'cost' && now - t.at < CROSSED_OFF) return Infinity;
      if (t.how === 'stalled' && now - t.at < STALE) mul = Math.max(mul, 1.9);
    }
    return mul;
  }

  crossedOff(play: ActionId, x: number, z: number, now: number): boolean {
    return this.price(play, x, z, now) === Infinity;
  }

  /** The next squad in hears what has already failed here. */
  learnFrom(other: PlayBook): void {
    for (const t of other.tried) {
      if (t.how !== 'cost' || this.tried.some(m => m.play === t.play && m.at === t.at)) continue;
      this.tried.push({ ...t });
      if (this.tried.length > KEPT) this.tried.shift();
    }
  }
}

/** Metres round a body that count as the same ground, how long men stay off it, and how long a single death is remembered. */
const PATCH = 3.4;
const SHUN = 40;
const PATCHES = 12;

interface Patch { x: number; y: number; z: number; at: number; deaths: number; until: number }

/** Ground men have just died on. Two in one place, and the rest go round. */
export class BadGround {
  private readonly patches: Patch[] = [];
  /** Any at all right now: the routes ask thousands of times, so the usual answer has to be free. */
  hot = 0;

  reset(): void {
    this.patches.length = 0;
    this.hot = 0;
  }

  /** A man died here. True when that makes it ground to stay off. */
  note(x: number, y: number, z: number, now: number): boolean {
    let p = this.patches.find(q => Math.abs(q.y - y) < 2 && Math.hypot(q.x - x, q.z - z) < PATCH && now - q.at < SHUN);
    if (!p) {
      if (this.patches.length >= PATCHES) this.patches.shift();
      this.patches.push(p = { x, y, z, at: now, deaths: 0, until: -1 });
    }
    p.deaths++;
    p.at = now;
    if (p.deaths < 2) return false;
    const fresh = p.until < now;
    p.until = now + SHUN;
    this.tick(now);
    return fresh;
  }

  /** Counts what is still hot. Once a second is plenty. */
  tick(now: number): void {
    let n = 0;
    for (const p of this.patches) if (p.until > now) n++;
    this.hot = n;
  }

  at(x: number, z: number, now: number): boolean {
    if (this.hot === 0) return false;
    for (const p of this.patches) if (p.until > now && Math.hypot(p.x - x, p.z - z) < PATCH * 0.8) return true;
    return false;
  }
}

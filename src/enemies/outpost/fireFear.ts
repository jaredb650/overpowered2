/**
 * Fear of the flamethrower (owner, 2026-12-04: "they should be terrified of you if you have a flamethrower ... or more determined
 * to kill you"). Not a system of its own: numbers fed into the morale, fall-back and surrender rules that already exist
 * (morale.ts, squad.ts `shouldFallBack`, prisoners.ts `signs`/`willingness`). No three.js state here beyond the player table, so
 * the numbers can be read and tested on their own.
 *
 *   sight      a man who sees a player holding the Kiln loses morale every second, more inside the hose's reach, more again
 *              with thermite in the fuel. The sight alone takes him only as low as `fireFloor` (panicked, never broken, whatever
 *              the Dread): what breaks
 *              him is what breaks anyone, men burning and men dying, and watching a man burn is worse with thermite.
 *   distance   a frightened man keeps `KEEP` metres from the hose: an order his squad gives him in its own planning that would
 *              take him nearer stops at that line, and a man inside it backs off. Never an order stealth, the Commander or a
 *              mission gives (an alarm run, a post): those are carried out.
 *   breaking   his squad falls back sooner (`fallBackBar`), and facing the fire is one more of the signs that make a man give up,
 *              with a little more willingness (`gives`).
 *   resolve    leaders and the Veteran take only `GRIT` of the sight fear and turn it into "kill him now": the leader orders a
 *              rush, which only the determined men carry all the way in; the rest hold at the line and give cover fire.
 *
 * Bosses of fire (the Crucible's Burner) are not men of the Outpost: no human trooper carries a flamethrower (none exists).
 */
import * as THREE from 'three';
import type { Personality } from './chatter/personality';
import { brokenBar } from './morale';

/** 0 no hose, 1 the Kiln, 2 the Kiln with thermite in the fuel. */
export type FireLevel = 0 | 1 | 2;

export const FIRE = {
  /** Metres within which the sight of the hose frightens. */
  sightRange: 30,
  /** Metres: the hose's reach (a flat shot lands about 11 m out), where the fear is worst and a frightened man will not go. */
  reach: 13,
  /** Morale a second at range, and inside `reach`. The fire watched burning (morale.ts `burning`) is 9 a man. */
  seen: 2.4,
  close: 5,
  /** Multiplies the sight fear and the fear of watching a thermite fire (a man burning with thermite on him). */
  thermite: 1.6,
  /** The sight alone takes morale down to this and no further (`PANICKED_AT` is 35, `BROKEN_AT` 12): thermite to its own. */
  floor: 24,
  thermiteFloor: 14,
  /** Share of the sight fear a determined man (leader, Veteran) takes. */
  grit: 0.3,
  /** Added to the squad's fall-back bar (morale under 45 + Dread x 0.3) while it faces the hose. */
  fallBack: 12,
  /** Added to his willingness to give up (rank's `gives`), with and without thermite. */
  gives: 0.12,
  thermiteGives: 0.22,
  /** Seconds between a squad's "kill him now" orders, and the chance at each look once it may (a look every morale tick). */
  rushGap: 22,
  rushChance: 0.12,
  /** Metres from the hose within which a determined leader orders the rush (he has to be close enough to mean it). */
  rushRange: 26,
} as const;

/** Metres a frightened man keeps from the hose. */
export const KEEP = FIRE.reach + 1;

/** Morale a second the sight of the hose takes from him (before his rank's own `fear` multiplier), at `dist` metres. */
export function fireSightFear(level: FireLevel, dist: number, determined: boolean): number {
  if (level === 0 || dist > FIRE.sightRange) return 0;
  const base = dist <= FIRE.reach ? FIRE.close : FIRE.seen;
  return base * (level === 2 ? FIRE.thermite : 1) * (determined ? FIRE.grit : 1);
}

/** Morale kept above the bar that breaks him, so the sight alone never breaks a man. */
export const ABOVE_BREAK = 1;

/**
 * How low the sight alone may take him: the level's floor, and never down to the morale at which this Dread breaks him
 * (`morale.ts brokenBar`: Dread lifts every bar, so at full Dread a man breaks at 42, above both floors).
 */
export const fireFloor = (level: FireLevel, dread = 0): number =>
  Math.max(level === 2 ? FIRE.thermiteFloor : FIRE.floor, brokenBar(dread) + ABOVE_BREAK);

/** The sight fear actually taken this tick: never below the floor (a man already under it loses nothing more to the sight). */
export function sightLoss(morale: number, perSecond: number, dt: number, level: FireLevel, dread = 0): number {
  const room = morale - fireFloor(level, dread);
  return room <= 0 ? 0 : Math.min(room, perSecond * dt);
}

/** Leaders and the Veteran: the fire makes them want him dead, not want to be elsewhere. */
export const isDetermined = (personality: Personality | null, leader: boolean): boolean => leader || personality === 'veteran';

/** Willingness to give up added while he faces the hose. */
export const fireGives = (level: FireLevel): number => (level === 2 ? FIRE.thermiteGives : level === 1 ? FIRE.gives : 0);

/** Watching a man burn with thermite on him is worse: this multiplies that fear (morale.ts `burnFear`). */
export const burnWatchScale = (thermite: boolean): number => (thermite ? FIRE.thermite : 1);

/**
 * Where `dest` must stop for a frightened man: unchanged when it is outside `KEEP` of the hose at `hose`, else pushed out along
 * the line from the hose through it (or through `from`, his own position, when the destination is on top of the hose). Writes
 * `out`; true when it moved.
 */
export function keepOut(hose: THREE.Vector3, dest: THREE.Vector3, from: THREE.Vector3, out: THREE.Vector3): boolean {
  let dx = dest.x - hose.x;
  let dz = dest.z - hose.z;
  let d = Math.hypot(dx, dz);
  if (d >= KEEP) {
    out.copy(dest);
    return false;
  }
  if (d < 0.5) {
    dx = from.x - hose.x;
    dz = from.z - hose.z;
    d = Math.hypot(dx, dz) || 1;
    if (d < 0.01) dx = 1;
  }
  out.set(hose.x + (dx / d) * KEEP, dest.y, hose.z + (dz / d) * KEEP);
  return true;
}

/** The players holding the hose, host first then each guest: rebuilt every morale tick. */
export interface Hose {
  readonly pos: THREE.Vector3;
  level: FireLevel;
}

interface WatchLike { held: boolean; holding: string; has(mod: string): boolean }
interface RemoteLike { watcher: WatchLike; char: { root: { position: THREE.Vector3 } }; downed?: boolean }
interface CtxLike {
  weapons?: unknown;
  player?: unknown;
  coop?: { remotes?: Map<unknown, RemoteLike> | { values(): Iterable<RemoteLike> } } | null;
}

const MAX_HOSES = 4;

export class Hoses {
  readonly list: Hose[] = Array.from({ length: MAX_HOSES }, () => ({ pos: new THREE.Vector3(), level: 0 as FireLevel }));
  n = 0;
  /** Was any of them thermite this tick, and any hose at all (for the lines and the hazard remarks). */
  thermite = false;

  /** `hostPos` is the host player's position (the AI's player). */
  refresh(ctx: CtxLike, hostPos: THREE.Vector3): void {
    this.n = 0;
    this.thermite = false;
    const wp = ctx.weapons as { current?: string; fitted?: ReadonlySet<string> } | undefined;
    const pl = ctx.player as { downed?: boolean; dead?: boolean } | undefined;
    if (wp?.current === 'kiln' && !pl?.downed) this.add(hostPos, wp.fitted?.has('kilnThermite') ? 2 : 1);
    const remotes = ctx.coop?.remotes;
    if (remotes) {
      for (const r of remotes.values()) {
        if (this.n >= MAX_HOSES) break;
        if (!r.watcher.held || r.watcher.holding !== 'kiln' || r.downed) continue;
        this.add(r.char.root.position, r.watcher.has('kilnThermite') ? 2 : 1);
      }
    }
  }

  private add(at: THREE.Vector3, level: FireLevel): void {
    const h = this.list[this.n++]!;
    h.pos.copy(at);
    h.level = level;
    if (level === 2) this.thermite = true;
  }

  /** The hose a man after `quarry` faces (within 2 m of it), or null. Alone, the one hose there is. */
  facing(quarry: THREE.Vector3 | null): Hose | null {
    if (this.n === 0) return null;
    if (!quarry) return this.list[0]!;
    for (let i = 0; i < this.n; i++) if (this.list[i]!.pos.distanceToSquared(quarry) < 4) return this.list[i]!;
    return null;
  }

  /** The nearest hose to a spot within `range`, or null. */
  nearest(at: THREE.Vector3, range: number): Hose | null {
    let best: Hose | null = null;
    let d2 = range * range;
    for (let i = 0; i < this.n; i++) {
      const d = this.list[i]!.pos.distanceToSquared(at);
      if (d < d2) {
        d2 = d;
        best = this.list[i]!;
      }
    }
    return best;
  }

  clear(): void {
    this.n = 0;
    this.thermite = false;
  }
}

/**
 * The Range readout's numbers (docs/notes/proving-ground.md, "Range"): the last hit (damage, where, how far, with what), damage
 * per second over the last 1 s and 5 s, and the last kill's time and shots. Fed by the game's own events (`weapon:fired`,
 * `enemy:hit`, `enemy:killed`) through `RangeControl`; no DOM or three.js here, so the tests read it as the game does.
 *
 * Time is the world's (`ctx.time.elapsed`): damage per second is per second the target lived through, slow motion included.
 */
import type { GoreRegion } from '../../characters/rig';
import type { ArmourOutcome } from '../../core/gameplay';

export type HitZone = 'head' | 'torso' | 'limb' | 'armour' | 'blast';

export const ZONE_LABEL: Readonly<Record<HitZone, string>> = {
  head: 'HEAD', torso: 'TORSO', limb: 'LIMB', armour: 'ARMOUR', blast: 'BLAST',
};

const TORSO: ReadonlySet<GoreRegion> = new Set<GoreRegion>(['chest', 'abdomen']);

/**
 * Where a hit landed, as the readout names it. A plate, helmet or shield in the way is "armour" whatever it covered; a hit with
 * no region (a blast's splash) is "blast".
 */
export function zoneOf(region: GoreRegion | undefined, armour: ArmourOutcome | undefined, headshot: boolean): HitZone {
  if (armour !== undefined) return 'armour';
  if (headshot || region === 'head') return 'head';
  if (!region) return 'blast';
  return TORSO.has(region) ? 'torso' : 'limb';
}

/** Hits kept for the damage-per-second windows. More than this many in 5 s (a minigun's pellets) only drops the oldest. */
export const HIT_RING = 512;
export const DPS_WINDOWS = [1, 5] as const;
/** Targets followed for time and shots to kill at once; the oldest is forgotten past this. */
const TRACKED_MOST = 96;

export interface LastHit {
  damage: number;
  zone: HitZone;
  /** What the armour made of the round, when there was armour in the way. */
  armour: ArmourOutcome | null;
  /** Metres from the shooter's eye to where it landed. */
  distance: number;
  weapon: string;
  at: number;
}

export interface LastKill {
  /** Seconds from the first hit on the target to the killing one. */
  ttk: number;
  /** Shots fired from the one that first hit it to the one that killed it; hits when nothing was fired (a mounted gun). */
  shots: number;
  /** True when `shots` counts hits, not shots. */
  byHits: boolean;
  weapon: string;
  distance: number;
}

interface Tracked {
  first: number;
  firstShot: number;
  hits: number;
}

export class RangeStats {
  /** Goes up on every change the screen shows (a hit, a kill, a reset): the screen redraws when it moves. */
  version = 0;
  last: LastHit | null = null;
  lastKill: LastKill | null = null;
  hits = 0;
  kills = 0;
  /** Shots the player has fired (`weapon:fired`), all weapons. */
  shots = 0;
  private readonly times = new Float64Array(HIT_RING);
  private readonly dealt = new Float64Array(HIT_RING);
  private head = 0;
  private count = 0;
  private readonly tracked = new Map<number, Tracked>();
  private readonly spare: Tracked[] = [];
  private readonly lastHit: LastHit = { damage: 0, zone: 'torso', armour: null, distance: 0, weapon: '', at: 0 };
  private readonly lastKillRec: LastKill = { ttk: 0, shots: 0, byHits: false, weapon: '', distance: 0 };

  /** The player fired (any weapon). */
  onShot(): void {
    this.shots++;
  }

  /** A hit on target `uid` at world time `now`. */
  onHit(uid: number, now: number, dealt: number, zone: HitZone, armour: ArmourOutcome | null, distance: number, weapon: string): void {
    const i = this.head;
    this.times[i] = now;
    this.dealt[i] = Math.max(0, dealt);
    this.head = (i + 1) % HIT_RING;
    if (this.count < HIT_RING) this.count++;
    this.hits++;
    const h = this.lastHit;
    h.damage = Math.max(0, dealt);
    h.zone = zone;
    h.armour = armour;
    h.distance = distance;
    h.weapon = weapon;
    h.at = now;
    this.last = h;
    let t = this.tracked.get(uid);
    if (!t) {
      if (this.tracked.size >= TRACKED_MOST) this.forgetOldest();
      t = this.spare.pop() ?? { first: 0, firstShot: 0, hits: 0 };
      t.first = now;
      // The shot that landed this hit was counted as it left the gun (`weapon:fired` comes before the round flies).
      t.firstShot = Math.max(0, this.shots - 1);
      t.hits = 0;
      this.tracked.set(uid, t);
    }
    t.hits++;
    this.version++;
  }

  /** Target `uid` died at `now`. Its time and shots to kill become the last kill's. Unknown targets (never hit here) are ignored. */
  onKill(uid: number, now: number, weapon: string, distance: number): void {
    const t = this.tracked.get(uid);
    if (!t) return;
    this.tracked.delete(uid);
    this.spare.push(t);
    const fired = this.shots - t.firstShot;
    const k = this.lastKillRec;
    k.ttk = Math.max(0, now - t.first);
    k.byHits = fired <= 0;
    k.shots = fired > 0 ? fired : t.hits;
    k.weapon = weapon;
    k.distance = distance;
    this.lastKill = k;
    this.kills++;
    this.version++;
  }

  /** Damage per second over the last `window` seconds before `now`. */
  dps(now: number, window: number): number {
    let sum = 0;
    for (let n = 0, i = (this.head - 1 + HIT_RING) % HIT_RING; n < this.count; n++, i = (i - 1 + HIT_RING) % HIT_RING) {
      if (now - this.times[i]! > window) break;
      sum += this.dealt[i]!;
    }
    return sum / window;
  }

  /** How many targets are being followed for time to kill (tests). */
  get following(): number {
    return this.tracked.size;
  }

  reset(): void {
    this.last = null;
    this.lastKill = null;
    this.hits = this.kills = 0;
    this.head = this.count = 0;
    for (const t of this.tracked.values()) this.spare.push(t);
    this.tracked.clear();
    this.version++;
  }

  private forgetOldest(): void {
    let oldest = -1;
    let at = Infinity;
    for (const [uid, t] of this.tracked) {
      if (t.first < at) {
        at = t.first;
        oldest = uid;
      }
    }
    const t = this.tracked.get(oldest);
    if (t) this.spare.push(t);
    this.tracked.delete(oldest);
  }
}

// --- What the screen shows ----------------------------------------------------------------------------------------

export interface ReadoutText {
  damage: string;
  zone: string;
  armour: string;
  distance: string;
  weapon: string;
  dps1: string;
  dps5: string;
  ttk: string;
  stk: string;
  killWeapon: string;
}

const ARMOUR_LABEL: Readonly<Record<ArmourOutcome, string>> = { stopped: 'STOPPED', through: 'PENETRATED', broken: 'BROKEN' };

/** Damage as shown: whole numbers from 10 up, one decimal below. */
export function fmtDamage(n: number): string {
  return n >= 10 ? String(Math.round(n)) : n.toFixed(1);
}

/** The screen's strings for the stats at `now`. A screen redraws only when one of these changes. */
export function readoutText(s: RangeStats, now: number, out: ReadoutText): ReadoutText {
  const h = s.last;
  out.damage = h ? fmtDamage(h.damage) : '--';
  out.zone = h ? ZONE_LABEL[h.zone] : '--';
  out.armour = h?.armour ? ARMOUR_LABEL[h.armour] : '';
  out.distance = h ? `${h.distance.toFixed(1)} M` : '--';
  out.weapon = h ? h.weapon : 'NO HITS ON FILE';
  out.dps1 = fmtDamage(s.dps(now, 1));
  out.dps5 = fmtDamage(s.dps(now, 5));
  const k = s.lastKill;
  out.ttk = k ? `${k.ttk.toFixed(2)} S` : '--';
  out.stk = k ? `${k.shots} ${k.byHits ? (k.shots === 1 ? 'HIT' : 'HITS') : k.shots === 1 ? 'SHOT' : 'SHOTS'}` : '--';
  out.killWeapon = k ? `${k.weapon} · ${k.distance.toFixed(0)} M` : 'NO KILLS ON FILE';
  return out;
}

export function emptyReadout(): ReadoutText {
  return { damage: '', zone: '', armour: '', distance: '', weapon: '', dps1: '', dps5: '', ttk: '', stk: '', killWeapon: '' };
}

/** A damage-per-second value rounded as the screen shows it, so a frame can tell whether the screen needs drawing without making text. */
export function shownDps(n: number): number {
  return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
}

/** A weapon or source id as the screen shows it: the weapon's name if it has one, else the id in capitals. */
export function sourceLabel(source: string, names: Readonly<Record<string, { name?: string } | undefined>>): string {
  const n = names[source]?.name;
  if (n) return n.toUpperCase();
  if (source === 'emplacement') return 'MOUNTED GUN';
  return source.replace(/[_-]+/g, ' ').toUpperCase();
}

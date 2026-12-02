/**
 * Burning men (gore overhaul 2, stage 3d; the rules are enemies/burnt.ts). A human on fire screams: the owner's
 * `screaming_on_fire` and `sad_screams_moaning` takes with `screaming_gurgling_dying` among them, and only those last once he
 * has burnt through and is going down. Burnt, with the fire out, and out of the fight (down, crawling, dying on his feet),
 * he sobs: `sobbing_dying` and `gurgling_dying`, with gaps, for as long as he lives. A man who dies screaming or sobbing
 * dies on a `screaming_gurgling_dying` take.
 *
 * Only the nearest `CAP` are heard at once, each with his own take after take and never the same one twice in a row. A
 * slot is held until its last take has played out, a death included, so a burning squad is three voices and not a choir.
 * Each screen runs this from what it already knows (burning is synced, `downed` is on every copy), so nothing goes on the
 * wire for it.
 *
 * The screamed words come later: `BURN_LINES_HOOK` in enemies/outpost/comms.ts.
 */
import type { AudioSystem, LoopHandle } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { rand } from '../core/math';
import { burnVoiceState, type BurnVoiceState } from '../enemies/burnt';
import { lookup } from './catalog';
import { DEAD_HANDLE } from './voices';

/** Men heard screaming or sobbing at once. */
export const BURN_VOICE_CAP = 3;
/** Metres past which a man is not picked. A voice already going carries on as it fades with distance. */
export const BURN_VOICE_RANGE = 55;
/** Seconds between looking for who should be heard. */
const SCAN = 0.25;
/** Seconds of breath between takes: on fire it is nearly one long scream, burnt it comes and goes. */
const SCREAM_GAP: readonly [number, number] = [0.1, 0.7];
const SOB_GAP: readonly [number, number] = [1.5, 4.5];
/** How a scream is chosen on fire, before he has burnt through: the dying takes are the rarer. */
const SCREAM_MIX: readonly (readonly [id: BurnVoiceId, weight: number])[] = [['burn_scream', 0.5], ['burn_moan', 0.35], ['burn_death', 0.15]];

export type BurnVoiceId = 'burn_scream' | 'burn_moan' | 'burn_death' | 'burn_sob';

/** Takes behind each id, from the catalogue. */
export function takesOf(id: BurnVoiceId): number {
  return lookup(id)?.files?.length ?? 1;
}

/**
 * The next take for a man: which sound and which of its takes, never the take he said last. `collapsing`: burnt through and
 * going down, so only the dying takes. `dying`: his death.
 */
export function pickBurnTake(
  state: Exclude<BurnVoiceState, null> | 'death', collapsing: boolean, lastId: string | null, lastTake: number, random: () => number = Math.random,
): { id: BurnVoiceId; take: number } {
  let id: BurnVoiceId;
  if (state === 'death' || (state === 'scream' && collapsing)) id = 'burn_death';
  else if (state === 'sob') id = 'burn_sob';
  else {
    let r = random();
    id = SCREAM_MIX[SCREAM_MIX.length - 1]![0];
    for (const [each, weight] of SCREAM_MIX) {
      if (r < weight) {
        id = each;
        break;
      }
      r -= weight;
    }
  }
  const count = takesOf(id);
  let take = Math.floor(random() * count) % count;
  if (id === lastId && take === lastTake && count > 1) take = (take + 1 + Math.floor(random() * (count - 1))) % count;
  return { id, take };
}

interface Slot {
  e: EnemyInstance | null;
  uid: number;
  handle: LoopHandle;
  /** World time the next take may start. */
  nextAt: number;
  state: BurnVoiceState;
  lastId: string | null;
  lastTake: number;
  /** His death take is playing: the slot is his until it ends. */
  dying: boolean;
}

/** What the rules need of a man that EnemyInstance does not promise: the game's Enemy has them all. */
type Body = EnemyInstance & { downed?: boolean; burnCollapseAt?: number };

export class BurnVoices {
  private readonly slots: Slot[] = Array.from({ length: BURN_VOICE_CAP }, () => ({
    e: null, uid: -1, handle: DEAD_HANDLE, nextAt: 0, state: null, lastId: null, lastTake: -1, dying: false,
  }));
  /** Men gone mortal or down by the wound system (host): out of the fight even on their feet. */
  private readonly hurt = new Set<number>();
  /** Men whose death took the head or the body apart: no voice to die with. */
  private readonly silenced = new Set<number>();
  private scanIn = 0;
  private now = 0;
  /** Takes started, for the checks. */
  played = 0;

  constructor(private readonly audio: AudioSystem) {}

  condition(e: EnemyInstance, condition: string): void {
    if (condition === 'mortal' || condition === 'downed') this.hurt.add(e.uid);
  }

  killed(e: EnemyInstance, headshot: boolean, gibbed: boolean): void {
    if (headshot || gibbed) this.silenced.add(e.uid);
  }

  private outOfFight(e: Body): boolean {
    return e.downed === true || (e.burnCollapseAt ?? 0) > 0 || this.hurt.has(e.uid);
  }

  /** What a man should sound like now, by the rules. */
  stateOf(e: EnemyInstance): BurnVoiceState {
    return burnVoiceState(e, this.outOfFight(e as Body));
  }

  update(now: number, alive: readonly EnemyInstance[], lx: number, ly: number, lz: number): void {
    this.now = now;
    for (const slot of this.slots) this.tend(slot);
    if (now < this.scanIn) return;
    this.scanIn = now + SCAN;
    this.fill(alive, lx, ly, lz);
  }

  /** One man's voice: follow him, end him, or start his next take when the last one is done. */
  private tend(slot: Slot): void {
    if (slot.dying) {
      if (!slot.handle.alive) this.free(slot);
      return;
    }
    const e = slot.e as Body | null;
    if (!e) return;
    if (!e.alive || e.uid !== slot.uid) {
      // He died, mid-scream or between sobs. A burst head or body has nothing to scream with.
      const voiced = slot.state !== null && e.uid === slot.uid && !this.silenced.has(e.uid);
      this.hurt.delete(slot.uid);
      this.silenced.delete(slot.uid);
      slot.handle.stop(0.12);
      if (voiced) {
        const pick = pickBurnTake('death', false, slot.lastId, slot.lastTake);
        slot.handle = this.audio.startLoop(pick.id, { position: e.center, variant: pick.take });
        if (slot.handle.alive) this.played++;
        slot.dying = slot.handle.alive;
        if (slot.dying) return;
      }
      this.free(slot);
      return;
    }
    slot.state = this.stateOf(e);
    if (slot.handle.alive) {
      slot.handle.setPosition(e.center);
      return;
    }
    if (slot.state === null) {
      // The fire is out and he fights on, or he got up: his last take is done, and so is he.
      this.free(slot);
      return;
    }
    if (slot.nextAt === 0) {
      slot.nextAt = this.now + rand(...(slot.state === 'scream' ? SCREAM_GAP : SOB_GAP));
      return;
    }
    if (this.now < slot.nextAt) return;
    const pick = pickBurnTake(slot.state, (e.burnCollapseAt ?? 0) > 0, slot.lastId, slot.lastTake);
    slot.handle = this.audio.startLoop(pick.id, { position: e.center, variant: pick.take });
    slot.lastId = pick.id;
    slot.lastTake = pick.take;
    slot.nextAt = 0;
    if (slot.handle.alive) this.played++;
  }

  /** Free slots go to the nearest men who should be heard and are not. */
  private fill(alive: readonly EnemyInstance[], lx: number, ly: number, lz: number): void {
    const range2 = BURN_VOICE_RANGE * BURN_VOICE_RANGE;
    for (const slot of this.slots) {
      if (slot.e || slot.dying) continue;
      let best: EnemyInstance | null = null;
      let bestD = range2;
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (!e.alive || this.has(e)) continue;
        const dx = e.position.x - lx, dy = e.position.y - ly, dz = e.position.z - lz;
        const d = dx * dx + dy * dy + dz * dz;
        if (d >= bestD || this.stateOf(e) === null) continue;
        bestD = d;
        best = e;
      }
      if (!best) return;
      slot.e = best;
      slot.uid = best.uid;
      slot.state = this.stateOf(best);
      // The first scream comes at once: catching fire is the moment.
      slot.nextAt = slot.state === 'scream' ? this.now : this.now + rand(...SOB_GAP) * 0.5;
      slot.lastId = null;
      slot.lastTake = -1;
    }
  }

  private has(e: EnemyInstance): boolean {
    for (const slot of this.slots) if (slot.e === e && !slot.dying) return true;
    return false;
  }

  private free(slot: Slot): void {
    slot.e = null;
    slot.uid = -1;
    slot.handle = DEAD_HANDLE;
    slot.state = null;
    slot.nextAt = 0;
    slot.dying = false;
  }

  reset(): void {
    for (const slot of this.slots) {
      slot.handle.stop(0.1);
      this.free(slot);
    }
    this.hurt.clear();
    this.silenced.clear();
    this.scanIn = 0;
    this.played = 0;
  }

  /** Who is heard now, for the checks. */
  heard(): { uid: number; state: BurnVoiceState | 'death'; id: string | null }[] {
    return this.slots.filter(s => s.e).map(s => ({ uid: s.uid, state: s.dying ? 'death' : s.state, id: s.lastId }));
  }
}

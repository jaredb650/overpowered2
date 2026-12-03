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
 * Now and then the take is words instead (docs/proposals/burn-lines-script.md): about 1 take in 5 on fire (`burnFire`, or
 * `burnWP` burning with white phosphorus), never two word-takes in a row and at least `FIRE_WORDS_GAP` s from the end of
 * his last line to the next; about 1 sob in 4 burnt and down (`burnDown`), `DOWN_WORDS_GAP` s apart; and his last words
 * (`burnLast`) in place of the dying take about 1 time in 2. The words are chatter rows in his soldier voice, picked by the
 * host's comms (`burnSpeech`, enemies/outpost/comms.ts `burnLine`) and played by the chatter voices, so a guest hears the
 * same line through the chatter path. A line holds its slot like a take (`burnVoiceGate`): no fourth voice, words or not.
 */
import type { AudioSystem, LoopHandle } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { rand } from '../core/math';
import { burnConceptFor, burnSpeech, burnVoiceGate, burnVoiceState, type BurnVoiceState } from '../enemies/burnt';
import { lookup } from './catalog';
import { DEAD_HANDLE } from './voices';
import { DevFlags } from '../core/devflags';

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

/**
 * The chance a take that may be words is words. After a line the gap passes over a scream or two (a sob or so down), which
 * may not be words, so these make about 1 take in 5 on fire and 1 sob in 4 down with the owner's takes as long as they are
 * (screams 2.8 to 6.8 s, sobs 3.8 to 4.8 s). The shares are checked in burnVoices.test.ts.
 */
export const FIRE_WORDS_CHANCE = 0.3;
export const DOWN_WORDS_CHANCE = 0.35;
/** Seconds from the end of a man's line before his next: on fire, and burnt and down. */
export const FIRE_WORDS_GAP = 6;
export const DOWN_WORDS_GAP = 10;
/** The chance his death is last words instead of a dying take. */
export const LAST_WORDS_CHANCE = 0.5;
/** On a co-op guest: seconds a dying man's take waits for the host's last words to arrive. */
export const GUEST_LAST_WORDS_WAIT = 0.4;

/**
 * Whether his next take is words: never right after words, and only once his last line is `FIRE_WORDS_GAP`
 * (`DOWN_WORDS_GAP` down) behind him.
 */
export function wantsWords(
  state: Exclude<BurnVoiceState, null>, wordsLast: boolean, sinceWords: number, random: () => number = Math.random,
): boolean {
  if (wordsLast) return false;
  if (sinceWords < (state === 'scream' ? FIRE_WORDS_GAP : DOWN_WORDS_GAP)) return false;
  return random() < (state === 'scream' ? FIRE_WORDS_CHANCE : DOWN_WORDS_CHANCE);
}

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
  /** His death take is playing, or his last words: the slot is his until they end. */
  dying: boolean;
  /** A dying take is due, at world time `deathAt`. */
  deathDue: boolean;
  deathAt: number;
  /** World time his words end: the slot is held, silent here, while the chatter voices say them. */
  speakUntil: number;
  /** Whether his last take was words, and when that line ended. */
  wordsLast: boolean;
  wordsEnd: number;
}

/** What the rules need of a man that EnemyInstance does not promise: the game's Enemy has them all. */
type Body = EnemyInstance & { downed?: boolean; burnCollapseAt?: number; burnSurvivor?: boolean };

export class BurnVoices {
  private readonly slots: Slot[] = Array.from({ length: BURN_VOICE_CAP }, () => ({
    e: null, uid: -1, handle: DEAD_HANDLE, nextAt: 0, state: null, lastId: null, lastTake: -1, dying: false,
    deathDue: false, deathAt: 0, speakUntil: 0, wordsLast: false, wordsEnd: -Infinity,
  }));
  /** Men gone mortal or down by the wound system (host): out of the fight even on their feet. */
  private readonly hurt = new Set<number>();
  /** Men whose death took the head or the body apart: no voice to die with. */
  private readonly silenced = new Set<number>();
  private scanIn = 0;
  private now = 0;
  /** Takes started, for the checks. */
  played = 0;
  /** Lines given a voice here, by concept, for the checks. */
  readonly spoken: Record<string, number> = {};
  /**
   * Seconds a dying man's take waits for last words from elsewhere: 0 where the words are decided here (the host, single
   * player), `GUEST_LAST_WORDS_WAIT` on a co-op guest, whose words come from the host.
   */
  lastWordsWait = 0;
  /** For the tests: the dice. */
  random: () => number = Math.random;

  constructor(private readonly audio: AudioSystem) {
    burnVoiceGate.admit = (e, concept, hold) => this.admit(e, concept, hold);
  }

  /**
   * A burnt man's words are about to be played (the chatter voices ask): yes if he holds a slot, or one is free for him,
   * and then the slot is his, silent here, for `hold` s. No when the nearest three have them all: words on the feed only.
   */
  admit(e: EnemyInstance, concept: string, hold: number): boolean {
    if (!DevFlags.burnAudio) return false;
    const last = concept === 'burnLast';
    let slot = this.slots.find(s => s.uid === e.uid && (s.e === e || s.dying)) ?? null;
    if (!slot) {
      slot = this.slots.find(s => !s.e && !s.dying) ?? null;
      if (!slot) return false;
      slot.e = e;
      slot.uid = e.uid;
      slot.state = this.stateOf(e);
      slot.lastId = null;
      slot.lastTake = -1;
    }
    slot.handle.stop(0.12);
    slot.handle = DEAD_HANDLE;
    slot.speakUntil = this.now + hold;
    slot.wordsEnd = slot.speakUntil;
    slot.wordsLast = true;
    slot.nextAt = 0;
    if (last || !e.alive) {
      slot.dying = true;
      slot.deathDue = false;
      // Said his last: on a guest whose copy has not died yet, he is not picked to scream again.
      this.silenced.add(e.uid);
    }
    this.spoken[concept] = (this.spoken[concept] ?? 0) + 1;
    return true;
  }

  /** Asks the host's comms for his words; true if they are being said (the gate took his slot). */
  private speak(slot: Slot, e: EnemyInstance, state: 'scream' | 'sob' | 'death'): boolean {
    const say = burnSpeech.say;
    if (!say) return false;
    return say(burnConceptFor(e, state), e) > 0 && this.now < slot.speakUntil;
  }

  condition(e: EnemyInstance, condition: string): void {
    if (condition === 'mortal' || condition === 'downed') this.hurt.add(e.uid);
  }

  killed(e: EnemyInstance, headshot: boolean, gibbed: boolean): void {
    if (headshot || gibbed) this.silenced.add(e.uid);
  }

  private outOfFight(e: Body): boolean {
    // A man who rolled his fire out (enemies/slowBurn.ts) is out of it for good, on his feet or not.
    return e.downed === true || (e.burnCollapseAt ?? 0) > 0 || e.burnSurvivor === true || this.hurt.has(e.uid);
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
      if (slot.handle.alive || this.now < slot.speakUntil) return;
      if (slot.deathDue) {
        if (this.now < slot.deathAt) return;
        // No last words came: he dies on a dying take.
        slot.deathDue = false;
        const pick = pickBurnTake('death', false, slot.lastId, slot.lastTake);
        slot.handle = this.audio.startLoop(pick.id, { position: slot.e?.center, variant: pick.take });
        if (slot.handle.alive) {
          this.played++;
          return;
        }
      }
      this.free(slot);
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
      slot.handle = DEAD_HANDLE;
      slot.speakUntil = 0;
      if (voiced) {
        slot.dying = true;
        // About half the time his last words, if the host has a line for him; else, or on a guest until the host's
        // words come, his dying take.
        if (this.random() < LAST_WORDS_CHANCE && this.speak(slot, e, 'death')) return;
        slot.deathDue = true;
        slot.deathAt = this.now + this.lastWordsWait;
        this.tend(slot);
        return;
      }
      this.free(slot);
      return;
    }
    slot.state = this.stateOf(e);
    if (slot.handle.alive) {
      slot.handle.setPosition(e.center);
      return;
    }
    // His words are in the air (the chatter voices play them from his body).
    if (this.now < slot.speakUntil) return;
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
    if (wantsWords(slot.state, slot.wordsLast, this.now - slot.wordsEnd, this.random) && this.speak(slot, e, slot.state)) return;
    slot.wordsLast = false;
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
        if (!e.alive || this.has(e) || this.silenced.has(e.uid)) continue;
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
      slot.wordsLast = false;
      slot.wordsEnd = -Infinity;
    }
  }

  private has(e: EnemyInstance): boolean {
    for (const slot of this.slots) if (slot.e === e && !slot.dying) return true;
    return false;
  }

  /** Slots holding a voice now: a take playing, words in the air, or a death waiting for its take. For the checks. */
  voices(): number {
    let n = 0;
    for (const s of this.slots) if (s.handle.alive || this.now < s.speakUntil) n++;
    return n;
  }

  private free(slot: Slot): void {
    slot.e = null;
    slot.uid = -1;
    slot.handle = DEAD_HANDLE;
    slot.state = null;
    slot.nextAt = 0;
    slot.dying = false;
    slot.deathDue = false;
    slot.deathAt = 0;
    slot.speakUntil = 0;
    slot.wordsLast = false;
    slot.wordsEnd = -Infinity;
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
    for (const k in this.spoken) delete this.spoken[k];
  }

  /** Who is heard now, for the checks. */
  heard(): { uid: number; state: BurnVoiceState | 'death'; id: string | null; words: boolean }[] {
    return this.slots.filter(s => s.e).map(s => ({ uid: s.uid, state: s.dying ? 'death' : s.state, id: s.lastId, words: this.now < s.speakUntil }));
  }
}

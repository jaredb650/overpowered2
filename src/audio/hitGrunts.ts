/**
 * Soldiers' pain grunts (docs/notes/audio.md, "Soldier pain grunts"): short wordless sounds in the man's own chatter voice, played
 * from his body when a hit damages him and he lives. Four kinds (`PAIN_KINDS`), each a pack of takes per soldier voice
 * (`pain_<kind>_<voice>`, made with Breeze TTS 2: docs/notes/voices.md, "Pain grunts"):
 *   - `grunt` a light hit: a short grunt through the teeth
 *   - `oof`   a blast or a blow: the wind knocked out of him
 *   - `yelp`  a big hit (30% of his health or more) or a lost limb: a sharp "agh!"
 *   - `cut`   a hit that cut his line mid-word (comms `comms:cut`): a choked cry that stops short, as the clip stops
 * They replace the owner's seven takes (`vox_hit_human`, one voice for every man, still in the catalogue) and, before those, the
 * synth `vox_pain` bark human soldiers had (enemies/damage.ts `cryOut`), so a hit never plays two pain sounds.
 *
 * Every screen runs this from `enemy:pained`, which the damage model emits from a living body's reaction to a hit: on the host,
 * for a guest's own guess, and for a hit the host decided that the guest only shows (which emits no `enemy:hit`), so nothing goes on the wire. No grunt for:
 *   - a dead man (death sounds own it), nor the hit that kills him, nor a guest's guess that it will (`killSoon`, `sure`, `doomed`),
 *     nor a man who went mortal or down this frame or before (his dying line is his: `GruntWho.dying`)
 *   - a man on fire or burnt (his voice is the burn voices'). A man the wound system has taken the voice from (`voiceless`: a lung
 *     or the throat) still grunts, without the shout (a yelp is an `oof`), and the dying test does not hold him back
 *   - a hit his plate stopped (the plate rings instead), a tick of fire or blood (`painfulHit`)
 *   - a man who grunted `GAP` s ago, so one man never machine-guns; and only `CAP` voices are going at once, the nearest kept.
 * The grunt is chosen at the end of the frame (`flush`, from reactions.ts `update`): a hit that cut his line (`comms:cut` of the same
 * moment, which on the host comes after the hit's event) gets the `cut` kind and the shorter `CUT_GAP`, never a second grunt.
 */
import type { Vector3 } from 'three';
import type { AudioSystem, GameEvents } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { burnHuman, burnMuted } from '../enemies/burnt';
import { painfulHit } from '../enemies/hitVoice';
import { PAIN_KINDS, PAIN_VOICES } from './catalog';

export { PAIN_KINDS, PAIN_VOICES };
/** What kind of sound a hit gets. */
export type PainKind = (typeof PAIN_KINDS)[number];
/** The catalogue id of one voice's pack of one kind. */
export function painId(kind: PainKind, voice: number): string {
  return `pain_${kind}_${PAIN_VOICES[voice]}`;
}
/**
 * Seconds between two grunts of one man. 0.9 until 2026-12-05; at 0.55 every round of a rifle fired at a normal tap rate gets
 * its grunt, and a man held under an SMG grunts about twice a second instead of once (a take is 0.21 to 0.72 s, so they barely
 * touch). `GRUNT_CAP` still keeps it to three men at once.
 */
export const GRUNT_GAP = 0.55;
/** The same when the hit cut his line: a man hit again just after a grunt still stops mid-word and cries out. */
export const CUT_GAP = 0.35;
/** Grunts going at once (a take is 0.21 to 0.72 s); more would be a choir. When full, a nearer man takes the farthest one's place. */
export const GRUNT_CAP = 3;
/** Metres past which a man does not grunt (the catalogue's `far` is 80). */
export const GRUNT_RANGE = 55;
/**
 * The grunt's play volume: whole. The level is set in the catalogue (`PAIN_LEVEL`); until 2026-12-05 this was 0.7, like the
 * dying line, which with the old level left the grunt 11 dB under the player's SMG at 10 m.
 */
export const GRUNT_VOLUME = 1;
/** A hit of this share of his health or more, or one that took a limb, is a big hit: a yelp. comms.ts `BIG_HIT` is the same. */
export const BIG_HIT = 0.3;
/** The share of light rounds that get an `oof` instead of a `grunt`, so a man does not make one sound only. */
export const LIGHT_OOF = 0.25;
/**
 * How much of his kind's pitch (enemies/data.ts `voice.pitch`, a brute 0.7) a take is bent by: half. The takes are a real man's
 * voice, and a whole 0.7 would make a slowed-down tape of it.
 */
export const KIND_PITCH_SHARE = 0.5;
/** How long a started grunt holds a slot: the longest take and a little. */
const TAKE_SECONDS = 0.7;
/** Damage types that knock the wind out of a man rather than cut or pierce him. */
const WINDED: ReadonlySet<string> = new Set(['explosive', 'melee', 'crush']);

interface Playing { until: number; uid: number; dist: number }
interface Pending { e: EnemyInstance; kind: PainKind; at: number }

/** What a grunt needs to know about a man that audio does not. */
export interface GruntWho {
  /** The soldier's chatter voice index, or -1 (a man with none gets one from his uid, so he still sounds like someone). */
  voice(e: EnemyInstance): number;
  /** A throat or lung wound has taken his voice: he cannot speak or shout (no yelp), but still grunts. */
  voiceless(e: EnemyInstance): boolean;
  /** His kind's own pitch (enemies/data.ts `voice.pitch`): a brute is lower than a trooper. */
  pitch(e: EnemyInstance): number;
  /** He went mortal or down (this frame or before): his dying line is playing or due, so no grunt over it. */
  dying?(e: EnemyInstance): boolean;
  /** A stun or seizure already has his voice, even if a different pellet hit him first. */
  groaning?(e: EnemyInstance): boolean;
}

/** The voice pack a man's grunts come from: his own chatter voice, else one of the four by his uid. */
export function gruntVoice(voice: number, uid: number): number {
  return voice >= 0 && voice < PAIN_VOICES.length ? voice : ((uid % PAIN_VOICES.length) + PAIN_VOICES.length) % PAIN_VOICES.length;
}

/** The kind of sound a painful hit gets (before any cut of his line, which makes it `cut`). */
export function painKind(e: Pick<EnemyInstance, 'maxHealth'>, damage: Pick<GameEvents['enemy:pained']['damage'], 'type'>,
  result: Pick<GameEvents['enemy:pained']['result'], 'dealt' | 'severed'>, random: () => number = Math.random): PainKind {
  if (result.dealt >= BIG_HIT * e.maxHealth || (result.severed?.length ?? 0) > 0) return 'yelp';
  if (WINDED.has(damage.type)) return 'oof';
  return random() < LIGHT_OOF ? 'oof' : 'grunt';
}

export class HitGrunts {
  /** Seconds (real) of each man's last grunt, by uid. */
  private readonly last = new Map<number, number>();
  private readonly cutAt = new Map<number, number>();
  private readonly playing: Playing[] = [];
  /** This frame's hurt men, played at its end (`flush`), when any cut of the same moment is known. */
  private readonly pending: Pending[] = [];
  /** For the tests and the readout. */
  played = 0;
  /** The id of the last grunt played, for the probes. */
  lastId = '';

  constructor(
    private readonly audio: AudioSystem,
    private readonly clock: () => number,
    private readonly listener: () => Vector3 | null,
    private readonly who: GruntWho,
    private readonly random: () => number = Math.random,
  ) {}

  /** `enemy:pained`. */
  hit({ enemy, damage, result }: GameEvents['enemy:pained']): void {
    if (result.headStun || !painfulHit(damage, result) || result.killed || result.killSoon || result.doomed || result.sure) return;
    const kind = painKind(enemy, damage, result, this.random);
    const now = this.clock();
    for (const p of this.pending) {
      if (p.e !== enemy) continue;
      // Two hits on one man in one frame (a shotgun's pellets): one grunt, the bigger kind.
      if (kind === 'yelp' || (kind === 'oof' && p.kind === 'grunt')) p.kind = kind;
      return;
    }
    this.pending.push({ e: enemy, kind, at: now });
  }

  /** `comms:cut`, of a man hit in this same moment (a death's or a lost limb's cut has no painful hit with it). */
  cut(enemy: EnemyInstance | null): void {
    if (!enemy) return;
    this.cutAt.set(enemy.uid, this.clock());
  }

  /** The end of the frame: each man hurt in it cries out once, `cut` if his line was cut in the same moment. */
  flush(): void {
    if (this.pending.length === 0) return;
    for (const p of this.pending) {
      const cut = this.cutAt.get(p.e.uid) === p.at;
      this.cry(p.e, p.at, cut ? 'cut' : p.kind, cut ? CUT_GAP : GRUNT_GAP);
    }
    this.pending.length = 0;
  }

  forget(uid: number): void {
    this.last.delete(uid);
    this.cutAt.delete(uid);
  }

  reset(): void {
    this.last.clear();
    this.cutAt.clear();
    this.playing.length = 0;
    this.pending.length = 0;
    this.played = 0;
    this.lastId = '';
  }

  private cry(e: EnemyInstance, now: number, kind: PainKind, gap: number): void {
    if (!e.alive || e.isBoss || e.machine || !burnHuman(e) || burnMuted(e) || this.who.groaning?.(e)) return;
    // A man a wound has taken the voice from (a lung, the throat) cannot speak or shout, but a round still gets a grunt or the
    // wind knocked out of him: his yelp is an `oof`. Every chest hit is a lung (enemies/wounds/zones.ts), so until 2026-12-05
    // most men went silent for good at their first centre-mass hit. He has no dying line either (reactions.ts marks him voiced),
    // so the dying test is only for men who can still speak.
    const muted = this.who.voiceless(e);
    if (!muted && this.who.dying?.(e)) return;
    if (muted && kind === 'yelp') kind = 'oof';
    const was = this.last.get(e.uid);
    // The Clone's labored breath needs space between hits in an automatic burst.
    if (was !== undefined && now - was < (e.id === 'clone_haywire' ? 1.45 : gap)) return;
    const at = this.listener();
    const dist = at ? at.distanceTo(e.center) : 0;
    if (dist > GRUNT_RANGE) return;
    for (let i = this.playing.length - 1; i >= 0; i--) if (this.playing[i]!.until <= now) this.playing.splice(i, 1);
    if (this.playing.length >= GRUNT_CAP) {
      // Full: the nearest are heard. A nearer man takes the farthest one's slot (the engine's family cap steals its voice).
      let far = 0;
      for (let i = 1; i < this.playing.length; i++) if (this.playing[i]!.dist > this.playing[far]!.dist) far = i;
      if (this.playing[far]!.dist <= dist) return;
      this.playing.splice(far, 1);
    }
    // A map that grows with the men who ever grunted: trimmed when it passes a squad's worth, of the men long since quiet.
    if (this.last.size > 96) for (const [uid, t] of this.last) if (now - t > 10) { this.last.delete(uid); this.cutAt.delete(uid); }
    this.last.set(e.uid, now);
    this.playing.push({ until: now + TAKE_SECONDS, uid: e.uid, dist });
    const id = e.id === 'clone_haywire' ? 'sump_clone_hurt' : painId(kind, gruntVoice(this.who.voice(e), e.uid));
    const pitch = 1 + (this.who.pitch(e) - 1) * KIND_PITCH_SHARE;
    this.audio.play(id, { position: e.center, volume: GRUNT_VOLUME, pitch });
    this.lastId = id;
    this.played++;
  }
}

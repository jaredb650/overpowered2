/**
 * Soldiers' pain grunts (squad chatter 2, soldier pain grunts): the owner's seven takes (`vox_hit_human`, docs/notes/audio.md,
 * "Soldier pain grunts") played from a man's body when a hit damages him and he lives. They replace the synth `vox_pain` bark
 * human soldiers had (enemies/damage.ts `cryOut`), so a hit never plays two pain sounds.
 *
 * Every screen runs this from `enemy:pained`, which the damage model emits from a living body's reaction to a hit: on the host,
 * for a guest's own guess, and for a hit the host decided that the guest only shows (which emits no `enemy:hit`), so nothing goes on the wire. No grunt for:
 *   - a dead man (death sounds own it), nor the hit that kills him, nor a guest's guess that it will (`killSoon`, `sure`, `doomed`)
 *   - a man on fire or burnt (his voice is the burn voices'), a man the wound system has taken the voice from (`voiceless`)
 *   - a hit his plate stopped (the plate rings instead), a tick of fire or blood (`painfulHit`)
 *   - a man who grunted `GAP` s ago, so one man never machine-guns; and only `CAP` voices are going at once.
 * A man hit while he is speaking has his line cut (comms `comms:cut`) and the grunt must come as it stops, so a cut of the same
 * moment gets the shorter `CUT_GAP`, whichever of the two events came first (on the host the grunt's event is first).
 */
import type { Vector3 } from 'three';
import type { AudioSystem, GameEvents } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { rand } from '../core/math';
import { burnHuman, burnMuted } from '../enemies/burnt';
import { painfulHit } from '../enemies/hitVoice';

export const HIT_GRUNT_ID = 'vox_hit_human';
/** Seconds between two grunts of one man. */
export const GRUNT_GAP = 0.9;
/** The same when the hit cut his line: a man hit again just after a grunt still stops mid-word and cries out. */
export const CUT_GAP = 0.35;
/** Grunts going at once (a take is 0.5 to 1.1 s); more would be a choir, and the nearest are kept. */
export const GRUNT_CAP = 3;
/** Metres past which a man does not grunt (the catalogue's `far` is 60). */
export const GRUNT_RANGE = 55;
/** The grunt's play volume, under the 0.7 of his dying line, and the take's own level is 0.2 against that one's 0.22. */
export const GRUNT_VOLUME = 0.7;
/**
 * His voice's pitch, a few percent apart (index into chatter/voices.ts `VOICES`: `t2` Veteran, `t3` Stickler, `t4` Rookie a little
 * higher and younger, `t5` Wiseguy a little lower), on top of the kind's own.
 */
export const VOICE_PITCH: readonly number[] = [0.97, 1.03, 1.06, 0.94];
/** Longest take, seconds: how long a started grunt holds a slot. */
const TAKE_SECONDS = 1.2;

interface Playing { until: number; uid: number; dist: number }

/** What a grunt needs to know about a man that audio does not: the soldier's voice index, and whether his throat is gone. */
export interface GruntWho {
  /** The soldier's voice index, or -1. */
  voice(e: EnemyInstance): number;
  /** A throat or lung wound has taken his voice. */
  voiceless(e: EnemyInstance): boolean;
  /** His kind's own pitch (enemies/data.ts `voice.pitch`): a brute is lower than a trooper. */
  pitch(e: EnemyInstance): number;
}

export class HitGrunts {
  /** Seconds (real) of each man's last grunt, by uid. */
  private readonly last = new Map<number, number>();
  private readonly hurtAt = new Map<number, number>();
  private readonly cutAt = new Map<number, number>();
  private readonly playing: Playing[] = [];
  /** For the tests and the readout. */
  played = 0;

  constructor(
    private readonly audio: AudioSystem,
    private readonly clock: () => number,
    private readonly listener: () => Vector3 | null,
    private readonly who: GruntWho,
  ) {}

  /** `enemy:pained`. */
  hit({ enemy, damage, result }: GameEvents['enemy:pained']): void {
    if (!painfulHit(damage, result) || result.killed || result.killSoon || result.doomed || result.sure) return;
    const now = this.clock();
    this.hurtAt.set(enemy.uid, now);
    this.cry(enemy, now, this.cutAt.get(enemy.uid) === now ? CUT_GAP : GRUNT_GAP);
  }

  /** `comms:cut`, of a man hit in this same moment (a death's or a lost limb's cut has no painful hit with it). */
  cut(enemy: EnemyInstance | null): void {
    if (!enemy) return;
    const now = this.clock();
    this.cutAt.set(enemy.uid, now);
    if (this.hurtAt.get(enemy.uid) === now) this.cry(enemy, now, CUT_GAP);
  }

  forget(uid: number): void {
    this.last.delete(uid);
    this.hurtAt.delete(uid);
    this.cutAt.delete(uid);
  }

  reset(): void {
    this.last.clear();
    this.hurtAt.clear();
    this.cutAt.clear();
    this.playing.length = 0;
    this.played = 0;
  }

  private cry(e: EnemyInstance, now: number, gap: number): void {
    if (!e.alive || e.isBoss || e.machine || !burnHuman(e) || burnMuted(e) || this.who.voiceless(e)) return;
    const was = this.last.get(e.uid);
    if (was !== undefined && now - was < gap) return;
    const at = this.listener();
    const dist = at ? at.distanceTo(e.center) : 0;
    if (dist > GRUNT_RANGE) return;
    for (let i = this.playing.length - 1; i >= 0; i--) if (this.playing[i]!.until <= now) this.playing.splice(i, 1);
    if (this.playing.length >= GRUNT_CAP) return;
    // A map that grows with the men who ever grunted: trimmed when it passes a squad's worth, of the men long since quiet.
    if (this.last.size > 96) for (const [uid, t] of this.last) if (now - t > 10) { this.last.delete(uid); this.hurtAt.delete(uid); this.cutAt.delete(uid); }
    this.last.set(e.uid, now);
    this.playing.push({ until: now + TAKE_SECONDS, uid: e.uid, dist });
    const v = this.who.voice(e);
    const tilt = v >= 0 && v < VOICE_PITCH.length ? VOICE_PITCH[v]! : 1 + rand(-0.03, 0.03);
    this.audio.play(HIT_GRUNT_ID, { position: e.center, volume: GRUNT_VOLUME, pitch: this.who.pitch(e) * tilt });
    this.played++;
  }
}

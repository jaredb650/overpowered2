import type { AudioPlayHandle, AudioSystem, CharacterInstance, Ctx, GameEvents } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { ENEMIES } from '../enemies/data';
import { hasGroanVoice, HEAD_STUN_HOLD } from '../enemies/hitVoice';
import { VOICES } from '../enemies/outpost/chatter/voices';
import { ELITES, isEliteId } from '../enemies/outpost/elite/plan';
import { soldierOf } from '../enemies/outpost/soldier';
import { gruntVoice, KIND_PITCH_SHARE, PAIN_VOICES } from './hitGrunts';

type Cue = GameEvents['gore:seize'];
interface Speaker { id: string; pitch: number }
interface Playing extends Cue { handle: AudioPlayHandle }
interface Stun { enemy: EnemyInstance; uid: number; until: number; handle: AudioPlayHandle | null }

function canGroan(e: EnemyInstance): boolean {
  const wounds = soldierOf(e)?.injuries;
  return e.alive && !wounds?.mute && wounds?.condition !== 'mortal' && wounds?.condition !== 'downed'
    && !e.char.severed.has('head') && hasGroanVoice(e);
}

function speaker(e: EnemyInstance): Speaker {
  const voice = soldierOf(e)?.voice ?? -1;
  if (isEliteId(e.id)) {
    // The squad leader can have the Preacher's voice even when his unit normally has another.
    const suffix = VOICES[voice];
    return { id: `agonal_${suffix?.startsWith('el') ? suffix : ELITES[e.id].voice}`, pitch: 1 };
  }
  const suffix = PAIN_VOICES[gruntVoice(voice, e.uid)];
  return { id: `agonal_${suffix}`, pitch: 1 + (ENEMIES[e.id].voice.pitch - 1) * KIND_PITCH_SHARE };
}

/** A single strained groan per seizure. The ragdoll outlives both the enemy and his pooled soldier record. */
export class SeizeVoices {
  private dead = new WeakMap<CharacterInstance, Speaker>();
  private readonly playing: Playing[] = [];
  private readonly stuns: Stun[] = [];

  constructor(private readonly ctx: Ctx, private readonly audio: AudioSystem) {
    ctx.events.on('enemy:spawned', ({ enemy }) => this.dead.delete(enemy.char));
    ctx.events.on('enemy:deathVoice', enemy => {
      this.stopStun(enemy);
      if (hasGroanVoice(enemy) && !(enemy as { noLastBreath?: boolean }).noLastBreath) this.dead.set(enemy.char, speaker(enemy));
    });
    ctx.events.on('enemy:pained', ({ enemy, result }) => {
      if (result.headStun && !result.killSoon && !result.doomed && !result.sure) this.stun(enemy);
    });
    ctx.events.on('gore:seize', cue => this.groan(cue));
  }

  busy(e: EnemyInstance): boolean {
    return this.stuns.some(s => s.enemy === e && s.uid === e.uid) || !!this.ctx.gore.seizure?.(e.char);
  }

  /** A stagger or limp KO has no posture to cue the sound. Give the head hit one take even in a burst. */
  private stun(e: EnemyInstance): void {
    if (this.busy(e) || !canGroan(e) || e.center.distanceToSquared(this.ctx.player.position) >= 36 ** 2) return;
    const who = speaker(e);
    const options = { position: e.center, pitch: who.pitch, volume: 0.8, delay: 0.06 };
    const handle = this.audio.playTracked?.(who.id, options) ?? null;
    if (!this.audio.playTracked) this.audio.play(who.id, options);
    this.stuns.push({ enemy: e, uid: e.uid, until: this.ctx.time.realElapsed + HEAD_STUN_HOLD, handle });
  }

  private stopStun(e: EnemyInstance): void {
    for (let i = this.stuns.length - 1; i >= 0; i--) {
      if (this.stuns[i]!.enemy !== e) continue;
      this.stuns[i]!.handle?.stop(0.02);
      this.stuns.splice(i, 1);
    }
  }

  private groan({ char, position, state }: Cue): void {
    if (position.distanceToSquared(this.ctx.player.position) >= 36 ** 2) return;
    let who: Speaker | undefined;
    if (state.living) {
      const alive = this.ctx.enemies?.alive;
      if (!Array.isArray(alive)) return;
      const e = alive.find(e => e.char === char);
      if (!e || !canGroan(e)) return;
      this.stopStun(e);
      who = speaker(e);
    } else {
      who = this.dead.get(char);
      this.dead.delete(char);
    }
    if (!who) return;
    const options = { position, pitch: who.pitch, volume: state.living ? 0.8 : 1 };
    if (!this.audio.playTracked) return this.audio.play(who.id, options);
    const handle = this.audio.playTracked(who.id, options);
    if (handle) this.playing.push({ char, state, position, handle });
  }

  update(): void {
    for (let i = this.stuns.length - 1; i >= 0; i--) {
      const { enemy, uid, until, handle } = this.stuns[i]!;
      if (enemy.uid === uid && this.ctx.time.realElapsed < until && canGroan(enemy) && !this.ctx.gore.headGoing?.(enemy.char)) {
        handle?.setPosition?.(enemy.center);
        continue;
      }
      handle?.stop(0.02);
      this.stuns.splice(i, 1);
    }
    for (let i = this.playing.length - 1; i >= 0; i--) {
      const { char, state, position, handle } = this.playing[i]!;
      if (this.ctx.gore.seizure?.(char) === state && state.phase !== 'fade' && !char.severed.has('head')
        && !this.ctx.gore.headGoing?.(char)) {
        handle.setPosition?.(position);
        continue;
      }
      handle.stop(state.phase === 'fade' ? 0.18 : 0.04);
      this.playing.splice(i, 1);
    }
  }

  reset(): void {
    for (const s of this.stuns) s.handle?.stop();
    this.stuns.length = 0;
    for (const p of this.playing) p.handle.stop();
    this.playing.length = 0;
    this.dead = new WeakMap();
  }
}

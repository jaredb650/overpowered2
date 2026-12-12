import type { Ctx, GameEvents } from '../../../core/contracts';
import type { EnemyInstance } from '../../../core/gameplay';
import { BURN_CONCEPTS } from '../../burnt';
import { HEAD_STUN_HOLD, painfulHit } from '../../hitVoice';
import type { CommsKind } from '../events';
import { classOf } from './condition';

/** The wound itself can prompt a fresh cry in the same frame as the hit. */
export function woundLine(kind: CommsKind): boolean {
  return classOf(kind) === 'pain' || kind === 'dying' || kind === 'elPainSelf' || kind === 'elBurnScream'
    || kind === 'execVictim' || kind === 'lastStand' || BURN_CONCEPTS.has(kind);
}

interface Hold { uid: number; until: number; stunnedUntil: number }

/**
 * The squad queue and the local audio player both need the damage events. A recording can still be
 * playing well after its estimated airtime, or have come from a relay outside the squad queue.
 */
export class SpeechInterrupts {
  private held = new WeakMap<EnemyInstance, Hold>();

  constructor(events: Ctx['events'], private readonly now: () => number, stop: (e: EnemyInstance, hard: boolean) => void) {
    const hurt = (e: EnemyInstance, seconds: number, stun = false) => {
      const until = now() + seconds;
      let hold = this.held.get(e);
      if (!hold || hold.uid !== e.uid) {
        hold = { uid: e.uid, until, stunnedUntil: -Infinity };
        this.held.set(e, hold);
      }
      hold.until = Math.max(hold.until, until);
      if (stun) hold.stunnedUntil = until;
      stop(e, stun);
    };
    const hit = ({ enemy, damage, result }: GameEvents['enemy:hit']) => {
      if (result.killed || result.killSoon || result.sure || result.doomed || result.headStun) return hurt(enemy, HEAD_STUN_HOLD, true);
      if (result.severed?.length || result.dealt >= 0.3 * enemy.maxHealth) return hurt(enemy, 1.2);
      if (painfulHit(damage, result) || (damage.type === 'shock' && result.dealt > 0)) hurt(enemy, 0.55);
    };
    events.on('enemy:hit', hit);
    // A guest can see a teammate's hit or kill without receiving either of the shooter's events.
    events.on('enemy:pained', hit);
    events.on('enemy:wounded', ({ enemy }) => hurt(enemy, 1.2));
    events.on('enemy:severed', ({ enemy }) => hurt(enemy, 1.2));
    events.on('enemy:condition', ({ enemy, condition }) => {
      if (condition !== 'healthy') hurt(enemy, 1.2);
    });
    events.on('enemy:deathVoice', e => stop(e, true));
    events.on('enemy:killed', ({ enemy }) => stop(enemy, true));
    events.on('enemy:spawned', ({ enemy }) => {
      this.held.delete(enemy);
      stop(enemy, true);
    });
  }

  allows(e: EnemyInstance, kind: CommsKind): boolean {
    if (kind === 'burnLast') return true;
    if (e.alive === false) return false;
    const hold = this.held.get(e);
    if (!hold || hold.uid !== e.uid) return true;
    const now = this.now();
    return now >= hold.until || (now >= hold.stunnedUntil && woundLine(kind));
  }

  reset(): void {
    this.held = new WeakMap();
  }
}

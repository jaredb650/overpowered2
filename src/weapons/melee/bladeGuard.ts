/**
 * The player's guard against another sword (docs/notes/duelists.md). A bullet costs a raised blade nothing; a swing does.
 * Each blow held on it strains it, heavy ones much more, and one too many knocks the blade aside: no guard and no parry for a
 * moment, and part of that blow comes through. A parry costs nothing and gives some back. The strain drains by itself.
 */
import { GUARD, type Blow } from '../../enemies/outpost/overtime/bosses/duel/numbers';

export type BlowMet = 'parry' | 'block' | 'broken';

export class BladeGuard {
  /** 0 fresh to `GUARD.most`. */
  strain = 0;
  /** Seconds left with the blade knocked aside. */
  broken = 0;
  private quiet = 9;

  tick(dt: number): void {
    if (this.broken > 0) {
      this.broken = Math.max(0, this.broken - dt);
      if (this.broken === 0) this.strain = 0;
      return;
    }
    this.quiet += dt;
    if (this.quiet >= GUARD.calm) this.strain = Math.max(0, this.strain - GUARD.recover * dt);
  }

  /** A blow on the guard. `sturdy`: share of its weight that tells (a greatsword stands more). */
  take(blow: Blow, parry: boolean, sturdy = 1): BlowMet {
    this.quiet = 0;
    if (parry) {
      this.strain = Math.max(0, this.strain - 25);
      return 'parry';
    }
    this.strain = Math.min(GUARD.most, this.strain + blow.guard * sturdy);
    if (!blow.crush && this.strain < GUARD.most) return 'block';
    this.strain = GUARD.most;
    this.broken = GUARD.brokenFor;
    return 'broken';
  }

  reset(): void {
    this.strain = this.broken = 0;
    this.quiet = 9;
  }
}

/**
 * What became of the last blow of a duelist's on the player of this machine: he asks it straight after dealing it
 * (`PlayerSystem.takeDamage` answers nobody). Null when it never landed at all.
 */
export const blowLanded: { result: BlowMet | 'hit' | null } = { result: null };

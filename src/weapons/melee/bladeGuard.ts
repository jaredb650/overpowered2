/**
 * The player's guard against another sword (docs/notes/duelists.md). A bullet costs a raised blade nothing; a swing does.
 * Each blow held on it strains it, heavy ones much more, and one too many knocks the blade aside: no guard and no parry for a
 * moment, and part of that blow comes through. A parry costs nothing and gives some back. The strain drains by itself.
 *
 * What turns a blow is the press, not how long the button is held after it: for `GUARD.parry` seconds from the moment it goes down
 * any blow that lands is parried, whether the finger is already up again, holds on into a guard, or found the sword still in its
 * sheath. Pressing over and over is no way through: each press soon after one that met nothing is good for half as long.
 */
import { GUARD, type Blow } from '../../enemies/outpost/overtime/bosses/duel/numbers';

export type BlowMet = 'parry' | 'block' | 'broken';

export class BladeGuard {
  /** 0 fresh to `GUARD.most`. */
  strain = 0;
  /** Seconds left with the blade knocked aside. */
  broken = 0;
  private quiet = 9;
  /** Seconds the last press is still good for, its share of the whole, and how long ago it was. */
  private turn = 0;
  private share = 1;
  private since = 9;

  /** The button has just gone down. */
  press(): void {
    if (this.broken > 0) return;
    this.share = this.since < GUARD.mash ? Math.max(GUARD.least, this.share / 2) : 1;
    this.since = 0;
    this.turn = GUARD.parry * this.share;
  }

  /** A blow landing now is turned. */
  get turning(): boolean {
    return this.turn > 0 && this.broken <= 0;
  }

  /** A press now would be a whole one: nobody has been hammering the button. */
  get composed(): boolean {
    return this.since >= GUARD.mash && this.broken <= 0;
  }

  tick(dt: number): void {
    this.turn = Math.max(0, this.turn - dt);
    this.since += dt;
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
      // The next press is a fresh one, however soon it comes: he may already be on his way again.
      this.since = 9;
      this.share = 1;
      this.strain = Math.max(0, this.strain - 25);
      return 'parry';
    }
    this.strain = Math.min(GUARD.most, this.strain + blow.guard * sturdy);
    if (!blow.crush && this.strain < GUARD.most) return 'block';
    this.strain = GUARD.most;
    this.broken = GUARD.brokenFor;
    this.turn = 0;
    return 'broken';
  }

  reset(): void {
    this.strain = this.broken = this.turn = 0;
    this.quiet = this.since = 9;
    this.share = 1;
  }
}

/**
 * What became of the last blow of a duelist's on the player of this machine: he asks it straight after dealing it
 * (`PlayerSystem.takeDamage` answers nobody). Null when it never landed at all.
 */
export const blowLanded: { result: BlowMet | 'hit' | null } = { result: null };

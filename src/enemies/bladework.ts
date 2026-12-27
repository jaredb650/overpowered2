/**
 * What a swordsman's blade does to things on their way to him (docs/notes/duelists.md). The damage model asks before a hit is
 * worked out, the projectiles ask before one touches him; an enemy without a sword has none (`Enemy.blade` is null) and
 * nothing here costs him anything.
 */
import type * as THREE from 'three';
import type { DamageInfo } from '../core/contracts';

/** `cut`: a round parted in the air. `block`, `parry`: a blade met with his. `open`: nothing in the way, not even the plate. */
export type BladeMeet = 'cut' | 'block' | 'parry' | 'open';

/**
 * While a duel is on, the Garrison holds its fire on a player who has put his gun away for it: those players (outpost/weapons.ts
 * asks, the duel's manager answers).
 */
export const duelHush = { who: new Set<object>() };
/** How many swordsmen stand on this machine: with none, a projectile asks nobody anything. */
export const bladesOut = { n: 0 };

export interface Bladework {
  /** A hit about to land. Null: it lands as on anyone, plates and all. */
  meet(d: DamageInfo): BladeMeet | null;
  /** A rocket, shell or grenade about to touch him, flying along `dir`. Null: it goes off on him. */
  turn(at: THREE.Vector3, dir: THREE.Vector3): 'back' | 'wide' | null;
  /** Share of a blast that shakes the man inside however much plate he has on. */
  readonly blastThrough: number;
  /** On his knees, beaten: he can be executed. */
  readonly kneeling: boolean;
  /** An execution has him now. */
  taken(): void;
}

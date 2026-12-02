/**
 * White phosphorus on an enemy (gore overhaul 2, stage 3c; `DevFlags.phosphorus`, `?wpburn=0` for napalm on a body as it
 * was). The rules and the reaction; the look is gore's (gore/phosphorus.ts, gore/fire.ts).
 *
 * - **What it is:** a burn whose `burnKind` is `'wp'`, set by whatever white phosphorus touched him (the rocket's cloud,
 *   weapons/wp.ts; the AC-130's round, progression/callins/ac130.ts; the Frame's mortar, frame/shoulders/mortar.ts). It is
 *   a sticky burn: rolling does not put it out, and it burns until he is dead or it runs out.
 * - **What it does:** it cooks him through in `PHOS_BURN_THROUGH_SECONDS` whatever his build (a direct napalm hit is 1 s, an
 *   ordinary fire 2.5 s on a Trooper and more on a bigger man), then he gives out over `PHOS_COLLAPSE_SECONDS` (napalm's is
 *   1.5 s) and dies. The cloud's own bite (14 every 0.25 s) is left to what this does not cook (bosses, machines, the
 *   Juggernaut), so the burn decides the death and the reaction has time to be seen.
 * - **The reaction ("caught by WP"), humans only** (`searedReacts`: not a zombie, a machine or a boss): he stops dead,
 *   beats and claws at himself (`seared` posture), staggers, goes to his knees as he gives out (`searedKneel`), and then
 *   down into the boxer's curl. Zombies keep coming, sparking.
 *
 * Co-op: the host's `burnKind === 'wp'` rides the top bit of the enemy record's `bits` byte (net/world/snapshot.ts
 * `PHOSPHORUS`), so a guest's copy burns with it too; the reaction's postures ride the posture number.
 */
import { DevFlags } from '../core/devflags';
import type { BurnKind, EnemyId } from '../core/gameplay';

/** Seconds of white phosphorus that cook a body through, whatever its build. */
export const PHOS_BURN_THROUGH_SECONDS = 1.5;
/** Seconds from burnt through to dead: on his knees, clawing. */
export const PHOS_COLLAPSE_SECONDS = 2;
/** Seconds between the lurches of a man caught by it, while he is still on his feet. */
export const PHOS_STAGGER: readonly [number, number] = [0.55, 1.0];

/** What the rules read off an enemy. Every field is on the game's `Enemy`; the tests may pass plain objects. */
export interface PhosFacts {
  readonly id: EnemyId;
  readonly isBoss: boolean;
  readonly def: { readonly fireproof?: boolean; readonly machine?: boolean; readonly mindless?: boolean };
  burnKind?: BurnKind;
  burning: number;
  burnCollapseAt?: number;
}

/** He burns with white phosphorus now, under the new rules. */
export function wpBurning(e: PhosFacts): boolean {
  return DevFlags.phosphorus && e.burnKind === 'wp' && (e.burning > 0 || (e.burnCollapseAt ?? 0) > 0);
}

/** Fire can cook him through (the fire rules): not built to burn, not a machine, a boss or the Juggernaut. */
export function cooksThrough(e: Pick<PhosFacts, 'id' | 'isBoss' | 'def'>): boolean {
  return !e.def.fireproof && !e.def.machine && !e.isBoss && e.id !== 'juggernaut';
}

/** A man caught by white phosphorus reacts to it: a man, not a zombie, a machine or a boss (behaviours.ts `fearsFire`). */
export function searedReacts(e: PhosFacts): boolean {
  return wpBurning(e) && !e.def.fireproof && !e.def.mindless && !e.def.machine && !e.isBoss;
}

/** His posture while it burns him: on his feet clawing, then on his knees once he has burnt through. */
export function searedPosture(e: PhosFacts): 'seared' | 'searedKneel' {
  return (e.burnCollapseAt ?? 0) > 0 ? 'searedKneel' : 'seared';
}

/**
 * Whether a white phosphorus cloud's own bite (weapons/wp.ts `tickDamage`) lands on him: not on one the new rules will
 * cook through anyway, so the burn, and not the cloud, says when he dies.
 */
export function cloudBites(e: { readonly id: EnemyId; readonly isBoss: boolean; readonly machine?: boolean; def?: PhosFacts['def'] }): boolean {
  if (!DevFlags.phosphorus || !DevFlags.fireRules) return true;
  return !cooksThrough({ id: e.id, isBoss: e.isBoss, def: e.def ?? { machine: e.machine } });
}

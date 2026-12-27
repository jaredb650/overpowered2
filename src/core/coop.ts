/**
 * The one answer to "is this browser a co-op guest in a running match": the world is the host's, and this game only draws it
 * and asks the host for what it wants done. False alone, on the host, and in a lobby walk (a session with no world yet).
 *
 * Six systems each had their own copy of this line; they all ask here now.
 */
import type { Ctx } from './contracts';
import { DevFlags } from './devflags';

type Session = NonNullable<Ctx['coop']>;
/** A game whose co-op world is up, as the type checker should read it after `isGuest` says yes. */
type InMatch = { coop: Session & { world: NonNullable<Session['world']> } };

export function isGuest<T extends Pick<Ctx, 'coop'>>(ctx: T): ctx is T & InMatch {
  return !!ctx.coop?.world && !ctx.coop.hosting;
}

/**
 * Do the squads have what the owner asked for in December 2026 (docs/notes/soldier-ai.md): looking after each other, working together,
 * the scenes, the tables, the last men, the drone? Yes, alone and in co-op (the owner turned it on there on 2026-12-27, once it was
 * proved). `?squads=alone` on the host's address keeps it out of co-op, to tell whether a fault there is this or something else.
 */
export function livelySquads(ctx: Pick<Ctx, 'coop'> | undefined): boolean {
  return !ctx?.coop || DevFlags.squadsInCoop;
}

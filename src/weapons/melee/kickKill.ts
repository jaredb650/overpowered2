/**
 * A kick that kills (owner, 2026-12-06): kicks cut nothing and open no wounds, so a man kicked dead used to look like a man
 * knocked down, and the owner chased bodies to finish men already dead. Two sounds say it, both the owner's own
 * (docs/notes/audio.md, "Kick kills"):
 *
 * - `kick_kill`, the kicker's own confirm: played flat (no position), on top of the kick's hit sound, whenever a kick of
 *   theirs kills a man: any kick move, the stomp, the hop's plant, and a body their kick threw that killed a man by bowling him
 *   over or splatting him on a wall (`KickFlight`). It is the kicker's feedback, like the hit marker (red on a kill), and is
 *   never sent to anyone.
 * - `kick_kill_grunt`, the dying man's grunt: one of the owner's two takes, from his head, when a kick kills him. The damage
 *   model plays it where it would play his dying line (`vox_dying_human`) and in its place, so he never grunts twice. It runs
 *   on every screen from the kill itself, as his dying line did. Not for a man whose head went (a stomp's burst, a gib), nor
 *   one burning, nor a husk or a machine: only a man with a human voice.
 */
import type { Ctx } from '../../core/contracts';
import { KICK_SOURCE_OF } from './kickData';

/**
 * Every damage source a kick kills with: each kick move's (the stomp and the hop's plant among them), a body bowling a man
 * over and a body splatting one on a wall.
 */
export const KICK_KILL_SOURCES: ReadonlySet<string> = new Set([
  ...Object.values(KICK_SOURCE_OF).filter(s => s !== ''), 'wallSplat', 'bodyBowl',
]);

/** True when a kill by this damage source is a kick's (the man grunts the kick grunt). */
export const isKickKill = (source: string): boolean => KICK_KILL_SOURCES.has(source);

/** The kicker's kill confirm (`kick_kill`), on the kicker's screen only. */
export function confirmKickKill(ctx: Pick<Ctx, 'audio'>): void {
  ctx.audio.play('kick_kill', { volume: 1 });
}

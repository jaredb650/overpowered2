/**
 * What is said in an execution (spec 6.3; stage D owns this file from here on and replaces the insides). Called by a scene's
 * `say` cues and by the core at the kill.
 *
 * Stage A ships today's voiced lines: the victim says one existing line, forced, on the cue (`beg` kneeling or cowering,
 * `dying` mortally wounded, `panic` panicked; floored men beg), and the kill cuts him off mid-word (`cut`). The witness line
 * is stage D's: until then the existing chatter reacts to the kill on its own (`enemy:executed`, `kit.ts deathFlags`).
 */
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import type { ExecId, ExecState } from './scene';

const VICTIM_KIND = { surrendered: 'beg', cower: 'beg', floor: 'beg', mortal: 'dying', panic: 'panic' } as const;

/** The victim's last words, said now over anything else he had going. */
export function victimLine(o: Outpost, s: Soldier, state: ExecState): void {
  o.comms.silence(s.e);
  o.comms.say(VICTIM_KIND[state], s, null, { force: true });
}

/** One man who saw it says something. Stage D's: nothing yet. */
export function witnessLine(_o: Outpost, _victim: Soldier, _id: ExecId): void {
  // Stage D (docs/proposals/executions-build.md 8.4) fills this in.
}

/** The kill: whatever he was saying stops mid-word. */
export function cut(o: Outpost, s: Soldier): void {
  o.comms.silence(s.e);
}

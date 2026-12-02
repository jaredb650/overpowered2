/**
 * A man speaks about his condition when it changes, not all the time (docs/proposals/squad-chatter-2.md, part A). Four times a
 * second, on the host, every soldier's condition (chatter/condition.ts) is read and compared with the last one:
 *
 *   knocked flat or getting up    dazed for `KNOCKED_DAZE` after he is up (`Soldier.dazedUntil`)
 *   goes dazed                    "...What hit me?" (`dazed`), unless he just said something (a helmet line already said it)
 *   comes out of it               "Okay. Okay, I'm good." (`cleared`), about half the time
 *   a Voice Box recruit           "Okay. I'm with you." once (`recruitJoin`), then now and then sorry to his old squad
 *                                 (`recruitSorry`) while any of them is in sight and earshot
 *
 * No allocation: one pass over the roster, the state kept on the soldier.
 */
import type { Comms } from '../comms';
import type { Outpost } from '../index';
import { BIT, KNOCKED_DAZE, conditionOf } from './condition';

/** Chance he says he is dazed, and that he says he is back. */
const SAY_DAZED = 0.6;
const SAY_CLEARED = 0.5;
/** Seconds between a recruit's apologies, at least. */
const SORRY_GAP = 9;
const SORRY_REACH = 30;

export function tickStates(o: Outpost, comms: Comms, now: number): void {
  for (const s of o.soldiers) {
    const e = s.e;
    if (!e.alive) continue;
    // Flat on the floor from a kick, a stomp or a blast, or on his way up: his head is not his own for a moment after.
    if (e.rising > 0 || (e.downed && !s.downed)) s.dazedUntil = now + KNOCKED_DAZE;
    const cond = conditionOf(s, now);
    const bit = BIT[cond];
    const was = s.chatCond;
    s.chatCond = bit;
    // A man in the middle of a conversation answers in it ("...What?"), not with a line of his own about his head.
    if (was === 0 || was === bit || comms.talk.busy(s.squad)) {
      recruit(o, comms, s, cond === 'captive', now);
      continue;
    }
    if (bit === BIT.dazed && now - s.spokeAt > 1.5 && Math.random() < SAY_DAZED) {
      const knocked = e.rising > 0 || e.downed;
      comms.say('dazed', s, null, { flags: { knocked, blast: !knocked && s.injuries.concussedUntil > now } });
    } else if (was === BIT.dazed && (bit === BIT.fine || bit === BIT.hurt || bit === BIT.armless) && Math.random() < SAY_CLEARED) {
      comms.say('cleared', s);
    }
    recruit(o, comms, s, cond === 'captive', now);
  }
}

/** A questioned man the Voice Box turned: he joins, and he is sorry. */
function recruit(o: Outpost, comms: Comms, s: Outpost['soldiers'][number], captive: boolean, now: number): void {
  const e = s.e as { nonHostile?: boolean };
  if (!captive || !s.questioned || e.nonHostile !== true) {
    if (s.recruitAt >= 0 && e.nonHostile !== true) s.recruitAt = -1;
    return;
  }
  if (s.recruitAt < 0) {
    s.recruitAt = now;
    comms.say('recruitJoin', s);
    return;
  }
  if (now - s.recruitAt < SORRY_GAP || Math.random() > 0.08) return;
  // His old squad, close enough to hear him, and still fighting.
  for (const m of o.soldiers) {
    if (m === s || !m.fighting || m.e.position.distanceTo(s.e.position) > SORRY_REACH) continue;
    s.recruitAt = now;
    comms.say('recruitSorry', s);
    return;
  }
}

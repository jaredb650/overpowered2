/**
 * What is said in an execution (spec 6.3, stage D). Called by a scene's `say` cues and by the core at the kill.
 *
 *   victimLine   the victim's cut-off last words (`execVictim`), forced over anything else he was saying, picked by his
 *                state (kneeling/surrendered/cower/floor, dying/mortal, panicked)
 *   witnessLine  one witness within 14 m reacts 0.4 to 1.2 s after a non-surrendered kill (`execWitness`), at most once
 *                every 20 s, replacing `manDown` / `deathSeen`; surrendered men keep the existing `prisonerSeen` conversation
 *   cut          the kill stops whatever the victim was saying within one frame (`comms:cut`)
 */
import type * as THREE from 'three';
import { HumanoidBone as HB } from '../../../characters/rig';
import type { ExecHost } from './creatures';
import { EXEC_VICTIM } from '../chatter/rules';
import type { Soldier } from '../soldier';
import type { ExecId, ExecState } from './scene';

const VICTIM_FLAG: Readonly<Record<ExecState, 'execKneel' | 'execDying' | 'execPanic'>> = {
  surrendered: 'execKneel',
  cower: 'execKneel',
  floor: 'execKneel',
  downed: 'execKneel',
  fours: 'execKneel',
  mortal: 'execDying',
  hurt: 'execDying',
  panic: 'execPanic',
  takedown: 'execPanic',
};

/** The victim's last words, said now over anything else he had going. Silent for muffled rear takedowns. */
export function victimLine(o: ExecHost, s: Soldier, state: ExecState): void {
  o.comms?.silence(s.e);
  if (state === 'takedown') return;
  o.comms?.say(EXEC_VICTIM, s, null, { force: true, flags: { [VICTIM_FLAG[state]]: true } });
}

/** An Elite still has a plate or a helmet on that part of him, by what is there to be seen (characters/elite/kit.ts names them). */
export function plated(char: { readonly bones: readonly THREE.Object3D[] }, part: 'head' | 'chest'): boolean {
  return char.bones[HB[part]]?.children.some(o => o.visible && /^elite(Plate|Helmet)/.test(o.name)) ?? false;
}

/** Where in every `grabbed` clip the last word is half said, seconds: `tools/voice/elite-grabbed.py` pads each to it. */
export const GRABBED_CUT = 2.3;
/** An Elite off his feet in the player's arms tells him what he is. Started `GRABBED_CUT` before the blow that ends it. */
export function grabbedLine(o: ExecHost, s: Soldier): void {
  if (!s.elite) return;
  o.comms?.silence(s.e);
  o.comms?.sayElite('grabbed', s, true);
}

/** One man who saw a non-surrendered execution reacts 0.4 to 1.2 s after the kill. */
export function witnessLine(o: ExecHost, victim: Soldier, id: ExecId): boolean {
  return o.comms?.talk?.witness.execution(victim, id) ?? false;
}

/** The kill: whatever he was saying stops within one frame. */
export function cut(o: ExecHost, s: Soldier): void {
  o.comms?.silence(s.e);
}

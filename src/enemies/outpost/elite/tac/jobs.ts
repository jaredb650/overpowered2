/**
 * Who does what. Dealt again whenever a man dies, goes down, gets up or the shield goes, so a dead man's work is picked up
 * (role replacement): the next shotgun steps into the empty place behind the shield, the flanks tighten, the gun that led
 * becomes the anchor. Pure over the soldiers' states.
 */
import type { Soldier } from '../../soldier';
import type { SlotKind } from './state';

const set = (s: Soldier, kind: SlotKind, index: number, side: 1 | -1): void => {
  const t = s.elite!.tactics;
  if (t.kind !== kind || t.index !== index) {
    t.planAt = 0;
    t.hasGoal = false;
    t.saidFlank = false;
    t.flared = false;
  }
  t.kind = kind;
  t.index = index;
  t.side = side;
};

/** Order in which men take the places behind a shield: shotguns first, then the SMG; the medic always gets the rear pocket. */
const SHELTER_RANK: Readonly<Record<string, number>> = { elite_gunner: 0, elite_smg: 1, elite_flamer: 2 };

const isGun = (s: Soldier): boolean => s.elite!.id === 'elite_lmg' || s.elite!.id === 'elite_brute';

/**
 * A shield team: the bearer is the anchor; shotguns, SMG, flamer and medic shelter; the machine guns hang back; riflemen
 * flank; rockets stay behind and a marksman perches. `men` are the team's living fighting men.
 */
function shielded(men: readonly Soldier[], bearer: Soldier): void {
  set(bearer, 'point', 0, 1);
  let place = 0;
  // Shotguns, then SMG, then flamer into the three places; the medic takes the rear pocket if it is free.
  for (let rank = 0; rank <= 2; rank++) {
    for (const s of men) {
      if (s === bearer || SHELTER_RANK[s.elite!.id] !== rank) continue;
      set(s, 'shelter', place, place % 2 === 0 ? -1 : 1);
      place++;
    }
  }
  for (const s of men) if (s.elite!.id === 'elite_warden') set(s, 'shelter', Math.max(place, 2), 1), place = Math.max(place, 2) + 1;
  let guns = 0, flanks = 0;
  for (const s of men) {
    if (s === bearer) continue;
    const id = s.elite!.id;
    if (isGun(s)) set(s, 'gun', guns, guns++ % 2 === 0 ? 1 : -1);
    else if (id === 'elite_trooper' || id === 'elite_riot') set(s, 'flank', flanks, flanks++ % 2 === 0 ? -1 : 1);
    else if (id === 'elite_rocketeer') set(s, 'rear', 0, 1);
    else if (id === 'elite_sniper') set(s, 'perch', 0, 1);
  }
}

/** No shield, and none lost: the anchor holds the middle, the quick ones go wide both ways, the medic follows the gun. */
function open(men: readonly Soldier[], anchor: Soldier): void {
  set(anchor, 'point', 0, 1);
  let guns = 0, flanks = 0;
  for (const s of men) {
    if (s === anchor) continue;
    const id = s.elite!.id;
    if (isGun(s)) set(s, 'gun', guns, guns++ % 2 === 0 ? 1 : -1);
    else if (id === 'elite_warden') set(s, 'medic', 0, 1);
    else if (id === 'elite_rocketeer') set(s, 'rear', 0, 1);
    else if (id === 'elite_sniper') set(s, 'perch', 0, 1);
    else set(s, 'flank', flanks, flanks++ % 2 === 0 ? -1 : 1);
  }
}

/** The shield is gone: the gun stays the base, the rest move by turns (index parity is the turn). */
function bounding(men: readonly Soldier[], anchor: Soldier): void {
  let movers = 0, guns = 0;
  for (const s of men) {
    const id = s.elite!.id;
    if (isGun(s)) set(s, s === anchor ? 'point' : 'gun', guns, guns++ % 2 === 0 ? 1 : -1);
    else if (id === 'elite_warden') set(s, 'medic', 0, 1);
    else if (id === 'elite_rocketeer') set(s, 'rear', 0, 1);
    else if (id === 'elite_sniper') set(s, 'perch', 0, 1);
    else set(s, 'bound', movers, movers++ % 2 === 0 ? -1 : 1);
  }
}

export function assignJobs(men: readonly Soldier[], anchor: Soldier, bearer: Soldier | null, lostShield: boolean): void {
  if (bearer) shielded(men, bearer);
  else if (lostShield) bounding(men, anchor);
  else open(men, anchor);
}

/** The man the formation is built on: the shield; else the one holding it before; else the heaviest gun; else the leader. */
export function pickAnchor(men: readonly Soldier[], bearer: Soldier | null, before: Soldier | null, leader: Soldier | null): Soldier {
  if (bearer) return bearer;
  if (before && men.includes(before)) return before;
  for (const s of men) if (s.elite!.id === 'elite_brute') return s;
  for (const s of men) if (s.elite!.id === 'elite_lmg') return s;
  if (leader && men.includes(leader)) return leader;
  return men[0]!;
}

/** The team's men and their shield, in one number: when it changes, jobs are dealt again. */
export function rosterKey(men: readonly Soldier[], shieldUp: boolean): number {
  let k = shieldUp ? 7 : 3;
  for (const s of men) k = (Math.imul(k, 31) + s.e.uid) | 0;
  return men.length * 0x100000000 + (k >>> 0);
}

/**
 * What the tactics builder keeps per man (`Soldier.elite.tactics`) and per team. The team brain (team.ts) writes where a man
 * should be and what he may do; his body carries it out (move.ts).
 */
import * as THREE from 'three';
import type { PostureName } from '../../../../characters/animation/postures';
import { Route } from '../../routes';
import type { Soldier } from '../../soldier';
import type { PrecomputedExit } from '../../platoon/exits';
import type { EliteTeam } from '../module';
import { Trail } from './geometry';

/**
 * His job in the formation. `none` leaves him to the ordinary soldier (no team, or an Advisor).
 *   point    the anchor, usually the shield: everyone is placed from him
 *   shelter  tucked behind the shield (index 0..2), broken out when fanned
 *   gun      the base of fire, back and to one side, shooting through the gap
 *   flank    swings wide
 *   rear     rockets from behind
 *   perch    a marksman up high
 *   medic    behind whoever he follows
 *   bound    no shield left: moving by turns
 *   vip      walled up round someone who matters
 *   hunt     after a player who has got away: his own way round
 */
export type SlotKind = 'none' | 'point' | 'shelter' | 'gun' | 'flank' | 'rear' | 'perch' | 'medic' | 'bound' | 'vip' | 'hunt';

/** `free`: fires when he can. `hold`: keeps his weapon down. `lane`: fires only while no friend is in the line. */
export type FireMode = 'free' | 'hold' | 'lane';
/** `threat`: squares to the player. `move`: looks where he goes. `watch`: looks at `watch`, wherever he walks. */
export type Face = 'threat' | 'move' | 'watch';

export interface TacticsState {
  kind: SlotKind;
  index: number;
  /** Which side of the anchor or the player is his: +1 right, -1 left. */
  side: 1 | -1;
  readonly goal: THREE.Vector3;
  hasGoal: boolean;
  /** 0 walks, 1 jogs, 2 sprints. */
  urgency: 0 | 1 | 2;
  /** A pace in m/s that overrides `urgency` when above 0. */
  speed: number;
  fire: FireMode;
  face: Face;
  readonly watch: THREE.Vector3;
  /** How he stands once there. */
  posture: PostureName;
  worn: PostureName | null;
  /** Walking: his own route, where it leads, when it was made, and whether he can walk straight there. */
  readonly route: Route;
  readonly routeTo: THREE.Vector3;
  routeAt: number;
  /** The last search found nothing. */
  noRoute: boolean;
  walkAt: number;
  direct: boolean;
  /** Stuck watch. */
  stallAt: number;
  readonly stallFrom: THREE.Vector3;
  stalls: number;
  /** Times he has been jammed hard enough to step aside: each turn he tries the other side. */
  jams: number;
  /** Lane: since when blocked (-1 clear). */
  blockedSince: number;
  laneClear: boolean;
  /** When he next picks a fresh position (flank, perch, hunt, vip). */
  planAt: number;
  /** Has called his flank on the radio. */
  saidFlank: boolean;
  /** Surging on the player's reload until then. */
  rushUntil: number;
  /** Metres of side-to-side while running (against a marksman). */
  weave: number;
  /** Broke out of the shelter and has reached the flare point: now he goes in. */
  flared: boolean;
  /** When he last threw a grenade back. */
  threwBackAt: number;
  /** His walk crossed a spot a friend died on and he was sent another way. */
  detoured: boolean;
}

export const freshTactics = (): TacticsState => ({
  kind: 'none', index: 0, side: 1, goal: new THREE.Vector3(), hasGoal: false, urgency: 1, speed: 0, fire: 'free', face: 'threat',
  watch: new THREE.Vector3(), posture: 'stand', worn: null, route: new Route(), routeTo: new THREE.Vector3(), routeAt: 0,
  walkAt: 0, direct: false, noRoute: false, stallAt: 0, stallFrom: new THREE.Vector3(), stalls: 0, jams: 0, blockedSince: -1, laneClear: true,
  planAt: 0, saidFlank: false, rushUntil: 0, threwBackAt: -99, detoured: false, weave: 0, flared: false,
});

/**
 * `form` and `fan` are the fight in the open; `stack`, `throw` and `entry` a room; `scatter` and `bound` after the shield;
 * `hunt` a lost player; `vip` the wall round someone; `hide` indoors under an air strike.
 */
export type Phase = 'form' | 'fan' | 'stack' | 'throw' | 'entry' | 'scatter' | 'bound' | 'hunt' | 'vip' | 'hide';

export interface Vip {
  kind: 'boss' | 'officer' | 'leader';
  /** Stable while he lives, so two teams never take the same one. */
  key: number;
  at(out: THREE.Vector3): THREE.Vector3;
  alive(): boolean;
  /** A walking mech: stand further off. */
  big: boolean;
}

export interface TeamBrain {
  readonly team: EliteTeam;
  anchor: Soldier | null;
  /** Set once a shield has ever led it: losing it is a moment. */
  hadShield: boolean;
  shielded: boolean;
  phase: Phase;
  phaseAt: number;
  /** The way the formation faces, flat and turned no faster than the shield can. */
  readonly fwd: { x: number; z: number };
  /** Where they think he is, and when they last had him. */
  readonly threat: THREE.Vector3;
  readonly lastDir: THREE.Vector3;
  seeing: boolean;
  seenAt: number;
  readonly trail: Trail;
  thinkAt: number;
  /** Changes when a man dies, goes down or gets up: jobs are dealt again. */
  roster: number;
  /** The lane the gunners are firing down (muzzle and aim), for others to keep out of. */
  laneUntil: number;
  readonly laneFrom: THREE.Vector3;
  readonly laneTo: THREE.Vector3;
  /** Rooms: the door the shield stacks on, the second door, the room, and when the entry stops being open. */
  door: PrecomputedExit | null;
  door2: PrecomputedExit | null;
  roomId: string | null;
  thrower: Soldier | null;
  thrownAt: number;
  entryUntil: number;
  nextEntryAt: number;
  /** After the shield. */
  boundGroup: 0 | 1;
  boundAt: number;
  vip: Vip | null;
  rushAt: number;
  smokeAt: number;
  angleSide: 1 | -1;
  angleAt: number;
  huntAt: number;
  /** Men lost from the flanks: the rest tighten in. */
  lostFlankers: number;
  /** Radio: once a phase. */
  said: Phase | null;
}

/**
 * True while the survival side has his legs (a roll, a drag, a shield over a casualty: survivalCore.ts `job`). The team
 * brain leaves him out of the formation then, and his place is taken. Read by shape so either side can be built first.
 */
export const onJob = (s: Soldier): boolean => {
  // A specialty that has his legs (a gun crew, a twin in his frenzy) counts as a job too.
  if (s.elite?.busy) return true;
  const job = (s.elite?.survival as { job?: string } | undefined)?.job;
  return job !== undefined && job !== 'none';
};

export function freshBrain(team: EliteTeam): TeamBrain {
  return {
    team, anchor: null, hadShield: false, shielded: false, phase: 'form', phaseAt: 0, fwd: { x: 0, z: 1 }, threat: new THREE.Vector3(),
    lastDir: new THREE.Vector3(0, 0, 1), seeing: false, seenAt: -99, trail: new Trail(), thinkAt: 0, roster: -1, laneUntil: 0,
    laneFrom: new THREE.Vector3(), laneTo: new THREE.Vector3(), door: null, door2: null, roomId: null, thrower: null, thrownAt: -99,
    entryUntil: 0, nextEntryAt: 0, boundGroup: 0, boundAt: 0, vip: null, rushAt: -99, smokeAt: -99, angleSide: 1, angleAt: 0,
    huntAt: 0, lostFlankers: 0, said: null,
  };
}

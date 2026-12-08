/** What an Advisor and his team remember (docs/notes/elite-advisors.md). Records are made once and reused. */
import * as THREE from 'three';
import type { Intel } from '../../perception';
import { Route } from '../../routes';
import type { Soldier } from '../../soldier';
import type { OutpostSquad } from '../../squad';
import type { Vault } from './path';
import { newVault } from './path';
import { SMOKE } from './numbers';

export type MoveKind = 'kick' | 'dive' | 'vault' | 'leap' | 'smoke' | 'roll' | 'slip' | 'patch';

/** The move he is in the middle of. One record a man, reused. */
export interface Move {
  /** Null when he is in none. */
  kind: MoveKind | null;
  /** Seconds in, and when it ends. */
  t: number;
  end: number;
  /** Where it started, where it goes, and for a kick where he is at the strike. */
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly mid: THREE.Vector3;
  /** His travel, m/s, for a body knocked out of it or killed in it. */
  readonly vel: THREE.Vector3;
  /** The way the move goes (flat, unit). */
  readonly dir: THREE.Vector3;
  yaw: number;
  mirror: boolean;
  /** What he aims and looks at, read by the animation as it plays. */
  readonly aim: THREE.Vector3;
  /** World points the animation reaches for: the hand on cover, the injector at a neck. */
  readonly anchors: { hand: THREE.Vector3; neck: THREE.Vector3 };
  /** Landing spot locked, strike or pop done, shots fired. */
  locked: boolean;
  done: boolean;
  shots: number;
  /** Damage taken since it began (what knocks him out of the air, or calls a kick off). */
  taken: number;
  /** Next glint of the tell. */
  flareAt: number;
  patient: Soldier | null;
  /** A leap: seconds in the air. */
  flight: number;
}

export interface AdvisorState {
  readonly move: Move;
  readonly vault: Vault;
  /** The one man of the team who carries the injector. */
  medic: boolean;
  smokes: number;
  /** When each may next be used, world time. */
  kickAt: number;
  diveAt: number;
  dodgeAt: number;
  jumpAt: number;
  patchAt: number;
  /** Where he last leapt from, and until when he will not go back there. */
  readonly leftFrom: THREE.Vector3;
  leftUntil: number;
  /** Until then he is getting up from something: no shots, no dodges. */
  recoverUntil: number;
  /** His bearing round the player, where he is going, and the way there. */
  bearing: number;
  readonly goal: THREE.Vector3;
  readonly route: Route;
  replanAt: number;
  /** Following the plain flow field to the player until then (the route let him down). */
  flowUntil: number;
  readonly stuckFrom: THREE.Vector3;
  stuckAt: number;
  stalls: number;
  /** How he is moving. */
  gait: 'sprint' | 'run' | 'stalk' | 'swagger' | 'engage';
  swaggering: boolean;
  crouched: boolean;
  /** When he last got sight of the player, and whether he had it a moment ago. */
  sawAt: number;
  hadSight: boolean;
  /** The last thing that threatened him. */
  threatAt: number;
  /** He is going through his own smoke to come out on the player. */
  throughSmoke: boolean;
  /** Being worked on by his team's medic. */
  patched: boolean;
  /** The man he is on his way to patch. */
  tending: Soldier | null;
  /** Lab: the next move to make, whatever the rules say. */
  order: MoveKind | 'swagger' | null;
}

const newMove = (): Move => ({
  kind: null, t: 0, end: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), mid: new THREE.Vector3(), vel: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 0, 1), yaw: 0, mirror: false, aim: new THREE.Vector3(),
  anchors: { hand: new THREE.Vector3(), neck: new THREE.Vector3() }, locked: false, done: false, shots: 0, taken: 0, flareAt: 0,
  patient: null, flight: 0,
});

export const freshAdvisor = (): AdvisorState => ({
  move: newMove(), vault: newVault(), medic: false, smokes: SMOKE.charges, kickAt: 0, diveAt: 0, dodgeAt: 0, jumpAt: 0, patchAt: 0,
  leftFrom: new THREE.Vector3(), leftUntil: 0,
  recoverUntil: 0, bearing: 0, goal: new THREE.Vector3(), route: new Route(), replanAt: 0, flowUntil: 0, stuckFrom: new THREE.Vector3(),
  stuckAt: 0, stalls: 0, gait: 'run', swaggering: false, crouched: false, sawAt: -99, hadSight: false, threatAt: -99,
  throughSmoke: false, patched: false, tending: null, order: null,
});

/** One team's shared mind. */
export interface Cell {
  readonly squad: OutpostSquad;
  /** What the player can see, for the blind routes. */
  readonly intel: Intel;
  /** When anybody may next drop smoke, kick or dive. */
  smokeAt: number;
  kickAt: number;
  diveAt: number;
  /** The player's place when bearings were last dealt, and when. */
  readonly dealtFrom: THREE.Vector3;
  dealtAt: number;
  thinkAt: number;
  /** The last cloud: where, and until when. */
  readonly cloud: THREE.Vector3;
  cloudUntil: number;
  /** Men it has had, and whether the last one has said so. */
  size: number;
  saidLast: boolean;
}

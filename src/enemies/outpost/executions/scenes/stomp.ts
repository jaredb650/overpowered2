/**
 * Execution `stomp` (Unified Tap-F Finisher):
 * Universal grounded head-stomp finisher for ALL downed enemies — physics ragdolls (`goreDown` from Sparta kicks / blasts),
 * rising enemies, collapsed enemies (`downed`), and scripted floored/crawling enemies (`floor`).
 *
 * At 0.10 s the boot starts rising as the camera frames the head. The four variations change
 * the lead leg, lift, pause and recovery. All land at 0.38 s with the same camera plunge, sound
 * and head burst. The weapon returns at 0.61 s and the player is free at 0.84 s.
 */
import * as THREE from 'three';
import type { ViewmodelRig } from '../../../../core/gameplay';
import { STOMP_FINISHERS, STOMP_FINISHER_TIMING } from '../../../../weapons/viewmodels/kicks/ground';
import { victimPoint, type ExecScene, type SceneApi } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The striking knee begins hoisting into a tight high bent-knee chamber over his skull. */
export const WINDUP = 0.10;
/** Duration passed to `viewmodel.kick('stomp', ...)`: each variation lands at KILL, stowed at 0.82 s. */
export const KICK_DURATION = STOMP_FINISHER_TIMING.duration;
/** Extended boot sole slams flat onto the skull (u=0.389) and triggers the head burst kill. */
export const KILL = WINDUP + STOMP_FINISHER_TIMING.impactAt;
/** Boot retracts with knee re-bend and the player's own gun starts back up. */
export const DRAW = 0.61;
/** Total scene duration (player freed back into combat). */
export const LENGTH = 0.84;

/** Standing lean-in distance from the victim's live skull floor projection (metres) and slight eye drop. */
export const DIST = 0.56;
export const DROP = 0.12;

const UP = new THREE.Vector3(0, 1, 0);
const _at = new THREE.Vector3();

// Draw once at windup, independently for each player. Keep the last stomp out of the first draw after a refill.
const stomps = new WeakMap<ViewmodelRig, { remaining: number[]; last: number }>();

function nextStomp(rig: ViewmodelRig): number {
  let bag = stomps.get(rig);
  if (!bag) {
    bag = { remaining: [], last: -1 };
    stomps.set(rig, bag);
  }
  const pool = bag.remaining;
  const refill = pool.length === 0;
  if (refill) {
    for (let i = 0; i < STOMP_FINISHERS.length; i++) if (i !== bag.last) pool.push(i);
  }
  const index = Math.floor(Math.random() * pool.length);
  const chosen = pool.splice(index, 1)[0]!;
  if (refill && bag.last !== -1) pool.push(bag.last);
  bag.last = chosen;
  return chosen;
}

function cue(api: SceneApi, name: string): void {
  const { ctx } = api;
  if (name === 'windup') {
    ctx.viewmodel.kick?.('stomp', KICK_DURATION, nextStomp(ctx.viewmodel));
    return;
  }
  if (name === 'impact') {
    victimPoint(api.char, 'head', undefined, _at);
    _at.y += 0.06;
    ctx.fx.bloodHit(_at, UP, 2.8);
    ctx.fx.bloodJet(_at, UP, 1.8);
    ctx.fx.impact(_at, UP, 'concrete', 1.2);
  }
}

const scene: ExecScene = {
  id: 'stomp',
  smooth: true,
  bodies: ['floor', 'downed'],
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    floor: { dist: DIST, aim: 'head', drop: DROP },
    downed: { dist: DIST, aim: 'head', drop: DROP },
  },
  ground: { anchor: 'head' },
  allowed: f => f.headWhole,
  // Common reliable finisher on scripted floor targets alongside floorPistol/floorKnife; sole automatic finisher on downed ragdolls.
  weight: f => (f.body === 'floor' ? 1.6 : 1),
  // Zero offset at GLIDE (0.20 s), crisp upward weight-load as knee coils high (0.316 s), hard plunge on skull impact, smooth rise back to standing.
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: 0.305, pitch: 0.064, drop: -0.064, ease: 'out' },
    { t: KILL, pitch: -0.075, drop: 0.075 },
    { t: KILL + 0.042, pitch: -0.115, drop: 0.119 },
    { t: KILL + 0.16, pitch: -0.045, drop: 0.045, ease: 'out' },
    { t: LENGTH - 0.02, pitch: 0, drop: -DROP, ease: 'inOut' },
  ],
  left: [],
  right: [],
  props: [],
  // Applied only on scripted floor targets; physics downed ragdolls keep their natural ragdoll pose untouched.
  victim: [
    { t: 0.12, shape: { tremble: 2.0 }, rate: 16 },
  ],
  cues: [
    { t: 0.03, say: 'victim' },
    { t: WINDUP, call: 'windup' },
    { t: WINDUP, sound: 'gear_rustle', at: 'head', volume: 0.65, pitch: 1.08 },
    { t: 0.24, sound: 'vox_pain', at: 'head', volume: 0.6, pitch: 1.15 },
    { t: KILL - 0.03, sound: 'stomp_hit', at: 'head', volume: 1.05 },
    { t: KILL - 0.03, sound: 'stomp_snap', at: 'head', volume: 1 },
    { t: KILL, shake: 0.45 },
    { t: KILL, kick: [-0.07, 0] },
    { t: KILL, fov: [5.5, 0.16] },
    { t: KILL, call: 'impact' },
  ],
  // Straight downward skull-crushing melee kill (`execute_stomp` -> guaranteed `gore.headshot(..., 'burst')`).
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 150, over: 100 },
  hooks: { cue },
};

export default scene;

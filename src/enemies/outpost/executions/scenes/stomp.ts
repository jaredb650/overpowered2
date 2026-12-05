/**
 * Execution `stomp` (Unified Tap-F Finisher):
 * Universal grounded head-stomp finisher for ALL downed enemies — physics ragdolls (`goreDown` from Sparta kicks / blasts),
 * rising enemies, collapsed enemies (`downed`), and scripted floored/crawling enemies (`floor`).
 *
 * Smooth, fluid, brutal choreography (0.78 s total):
 *   - 0.00..0.20 s  Magnet & Frame: player glides smoothly beside the victim's live skull, weapon holsters out of frame,
 *                   camera pitches cleanly down (~60-65 deg) to frame his head squarely under the right boot.
 *   - 0.13..0.32 s  High Boot Wind-Up: real first-person leg/boot viewmodel (`viewmodel.kick('stomp', ...)`) hoists high
 *                   into the upper-center viewport directly over his skull with a subtle upward camera lift.
 *   - 0.38 s        Stomp Impact & Head Burst: heel slams down onto the skull, camera plunges & shakes, `stomp_hit` crunches,
 *                   and `execute_stomp` bursts the head (`gore.headshot(..., 'burst')`) with upward blood/bone spray.
 *   - 0.58..0.78 s  Smooth Exit: boot retracts, camera eases back to standing eye height & level pitch, weapon draws back up.
 */
import * as THREE from 'three';
import { victimPoint, type ExecScene, type SceneApi } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Right boot begins hoisting into upper-center frame over his skull. */
export const WINDUP = 0.11;
/** Duration passed to `viewmodel.kick('stomp', ...)`: apex at 0.305 s (u=0.30), slam at 0.357 s (u=0.38), stowed at 0.76 s. */
export const KICK_DURATION = 0.65;
/** Heel slams down onto the skull and triggers the head burst kill. */
export const KILL = 0.36;
/** Boot retracts and the player's own gun starts back up. */
export const DRAW = 0.58;
/** Total scene duration (player freed back into combat). */
export const LENGTH = 0.78;

/** Standing lean-in distance from the victim's live skull floor projection (metres) and slight eye drop. */
export const DIST = 0.56;
export const DROP = 0.14;

const UP = new THREE.Vector3(0, 1, 0);
const _at = new THREE.Vector3();

function cue(api: SceneApi, name: string): void {
  const { ctx } = api;
  if (name === 'windup') {
    ctx.viewmodel.kick?.('stomp', KICK_DURATION);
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
  bodies: ['floor', 'downed'],
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    floor: { dist: DIST, aim: 'head', drop: DROP },
    downed: { dist: DIST, aim: 'head', drop: DROP },
  },
  allowed: f => f.headWhole,
  // Common reliable finisher on scripted floor targets alongside floorPistol/floorKnife; sole automatic finisher on downed ragdolls.
  weight: f => (f.body === 'floor' ? 1.6 : 1),
  // Zero offset at GLIDE (0.20 s), subtle lift as boot hoists high, hard downward plunge on skull impact, smooth rise back to standing.
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: 0.3, pitch: 0.06, drop: -0.025, ease: 'out' },
    { t: KILL, pitch: -0.1, drop: 0.065, ease: 'in' },
    { t: KILL + 0.15, pitch: -0.06, drop: 0.04, ease: 'out' },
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

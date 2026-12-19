/**
 * Execution `stomp` (Unified Tap-F Finisher):
 * Universal grounded head-stomp finisher for ALL downed enemies — physics ragdolls (`goreDown` from Sparta kicks / blasts),
 * rising enemies, collapsed enemies (`downed`), and scripted floored/crawling enemies (`floor`).
 *
 * Pick the camera, boot path and impact cues together. The grounded stamps hit at 0.38 s.
 * The jump adds a crouch and takeoff, then drives both boots down on the falling half of the arc.
 */
import * as THREE from 'three';
import type { ViewmodelRig } from '../../../../core/gameplay';
import { STOMP_FINISHERS, STOMP_FINISHER_TIMING } from '../../../../weapons/viewmodels/kicks/ground';
import { playerBlocked } from '../place';
import { GLIDE, victimPoint, type CamKey, type Cue, type ExecScene, type SceneApi } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The striking knee begins hoisting into a tight high bent-knee chamber over his skull. */
export const WINDUP = 0.10;
/** Time from the leg cue to the boot leaving the frame. */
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

// Launch once the glide ends. 400 ms of flight puts the apex 20 cm above the spot.
const TAKEOFF = GLIDE;
const LAND = TAKEOFF + 0.40;
const HEIGHT = 9.81 * (LAND - TAKEOFF) ** 2 / 8;
const JUMP = STOMP_FINISHERS.findIndex(p => p.style === 'jump');

// Draw once per execution. Keep the last stomp out of the first draw after a refill.
const stomps = new WeakMap<ViewmodelRig, { remaining: number[]; last: number }>();

function nextStomp(rig: ViewmodelRig, canJump: boolean): number {
  let bag = stomps.get(rig);
  if (!bag) {
    bag = { remaining: [], last: -1 };
    stomps.set(rig, bag);
  }
  const pool = bag.remaining;
  if (!canJump && pool.includes(JUMP)) pool.splice(pool.indexOf(JUMP), 1);
  const refill = pool.length === 0;
  if (refill) {
    for (let i = 0; i < STOMP_FINISHERS.length; i++) {
      if (i !== bag.last && (canJump || i !== JUMP)) pool.push(i);
    }
  }
  const index = Math.floor(Math.random() * pool.length);
  const chosen = pool.splice(index, 1)[0]!;
  if (refill && bag.last !== -1 && (canJump || bag.last !== JUMP)) pool.push(bag.last);
  bag.last = chosen;
  return chosen;
}

function cue(api: SceneApi, name: string, variant: number): void {
  const { ctx } = api;
  if (name === 'windup') {
    ctx.viewmodel.kick?.('stomp', KICK_DURATION, variant);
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

const base = {
  id: 'stomp',
  smooth: true,
  bodies: ['floor', 'downed'],
  fov: 76,
  framing: {
    floor: { dist: DIST, aim: 'head', drop: DROP },
    downed: { dist: DIST, aim: 'head', drop: DROP },
  },
  ground: { anchor: 'head' },
  allowed: f => f.headWhole,
  // Common reliable finisher on scripted floor targets alongside floorPistol/floorKnife; sole automatic finisher on downed ragdolls.
  weight: f => (f.body === 'floor' ? 1.6 : 1),
  left: [],
  right: [],
  props: [],
  // Applied only on scripted floor targets; physics downed ragdolls keep their natural ragdoll pose untouched.
  victim: [
    { t: 0.12, shape: { tremble: 2.0 }, rate: 16 },
  ],
  // Straight downward skull-crushing melee kill (`execute_stomp` -> guaranteed `gore.headshot(..., 'burst')`).
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, 0], force: 150, over: 100 },
} satisfies Omit<ExecScene, 'camera' | 'cues' | 'killAt' | 'drawAt' | 'length'>;

const straight: CamKey[] = [
  { t: 0.2, pitch: 0, drop: 0 },
  { t: 0.305, pitch: 0.064, drop: -0.064, ease: 'out' },
  { t: KILL, pitch: -0.075, drop: 0.075 },
  { t: KILL + 0.042, pitch: -0.115, drop: 0.119 },
  { t: KILL + 0.16, pitch: -0.045, drop: 0.045, ease: 'out' },
  { t: LENGTH - 0.02, pitch: 0, drop: -DROP, ease: 'inOut' },
];

// Negative yaw turns the torso right, leaving the head just left of centre for the left heel.
// Hold the angle through the plant and unwind as the foot comes back under the player.
const side: CamKey[] = [
  { t: 0.075, yaw: 0 },
  { t: 0.20, yaw: -0.22, pitch: 0.025, drop: 0.025 },
  { t: 0.29, yaw: -0.43, pitch: 0.05, drop: -0.058 },
  { t: KILL, yaw: -0.52, pitch: -0.005, drop: 0.075 },
  { t: KILL + 0.05, yaw: -0.53, pitch: -0.05, drop: 0.115 },
  { t: KILL + 0.14, yaw: -0.49, pitch: -0.02, drop: 0.04 },
  { t: 0.72, yaw: -0.09, drop: -0.08 },
  { t: LENGTH, yaw: 0, drop: -DROP },
];

// The body follows the parabola. The eye only adds the bend before takeoff and the landing compression.
const jump: CamKey[] = [
  { t: 0, drop: 0 },
  { t: 0.13, drop: 0.21, pitch: -0.035 },
  { t: TAKEOFF, drop: -DROP, pitch: 0.018 },
  { t: (TAKEOFF + LAND) / 2, drop: -DROP, pitch: 0.025 },
  { t: LAND - 0.055, drop: -DROP, pitch: 0.065 },
  { t: LAND, drop: -0.055, pitch: 0.054 },
  { t: LAND + 0.075, drop: 0.17, pitch: -0.018 },
  { t: LAND + 0.20, drop: 0.025, pitch: 0 },
  { t: LAND + 0.42, drop: -DROP },
];

export const STOMP_TAKES: readonly ExecScene[] = STOMP_FINISHERS.map(({ style }, variant) => {
  const jumping = style === 'jump';
  const killAt = jumping ? LAND : KILL;
  const windup = jumping ? LAND - STOMP_FINISHER_TIMING.impactAt : WINDUP;
  const cues: Cue[] = [
    { t: 0.03, say: 'victim' },
    { t: WINDUP, sound: 'gear_rustle', at: 'head', volume: 0.65, pitch: 1.08 },
  ];
  if (jumping) cues.push({ t: TAKEOFF, sound: 'player_jump', at: 'player', volume: 0.82 });
  cues.push(
    { t: windup, call: 'windup' },
    { t: killAt - 0.14, sound: 'vox_pain', at: 'head', volume: 0.6, pitch: 1.15 },
    { t: killAt - 0.03, sound: 'stomp_hit', at: 'head', volume: 1.05 },
    { t: killAt - 0.03, sound: 'stomp_snap', at: 'head', volume: 1 },
    { t: killAt, shake: 0.45 },
    { t: killAt, kick: [-0.07, 0] },
    { t: killAt, fov: [5.5, 0.16] },
    { t: killAt, call: 'impact' },
  );
  return {
    ...base, killAt, cues,
    length: LENGTH + (killAt - KILL),
    drawAt: DRAW + (killAt - KILL),
    camera: jumping ? jump : style === 'side' ? side : straight,
    hop: jumping ? { takeoff: TAKEOFF, height: HEIGHT } : undefined,
    hooks: {
      cue: (api, name) => cue(api, name, variant),
      end: (api, aborted) => { if (aborted) api.ctx.viewmodel.cancelKick?.(); },
    },
  };
});

const scene: ExecScene = {
  ...STOMP_TAKES[0]!,
  selectTake(ctx, spot) {
    const canJump = !playerBlocked(ctx.physics, _at.copy(spot).addScaledVector(UP, HEIGHT));
    return STOMP_TAKES[nextStomp(ctx.viewmodel, canJump)]!;
  },
};

export default scene;

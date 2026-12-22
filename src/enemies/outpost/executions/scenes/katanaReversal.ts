/** Reversal. A low toss across the picture, a reverse catch and a single weighted drop. */
import * as THREE from 'three';
import { HumanoidBone } from '../../../../characters/rig';
import type { CapsuleHit } from '../../../../core/contracts';
import { stabTrunkBehind } from '../../../../gore/stabHole';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { guardFrame } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, SceneApi } from '../scene';
import { OUT_L, OUT_R } from './katanaShake';

const SHOW = 0.16, CATCH = 0.52, DROP = 0.62, HIT = 0.665, STOP = 0.70;
const PULL = 0.875, CLEAR = 1.018, HIDE = 1.28;
const framing = { dist: 0.76, aim: 'midChest', drop: 0.25 } as const;
const axis = new THREE.Vector3(0, 0, 1);
const line = new THREE.Vector3(-0.30, -0.28, -0.90).normalize();
const facing = new THREE.Vector3(1, 0, 0);
const tip = 0.8687;
const poised = 1.015;
const loaded = 1.045;
const depth = 0.19;
const contactSpeed = 2 * (loaded - tip) / (HIT - DROP);
const guard = new THREE.Vector3(), dir = new THREE.Vector3(), edge = new THREE.Vector3();
const target = new THREE.Vector3(), world = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const start = new THREE.Vector3(-0.22, -0.76, -0.52);
const reach = new THREE.Vector3(), wrist = new THREE.Quaternion();

const localEntry = new THREE.Vector3(), entryView = new THREE.Vector3();
let entryBone = -1;
const contact: CapsuleHit = {
  point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, distance: 0, region: 'chest',
};

// Resolve the entry while the rig and plates still belong to the living actor.
// The same ray drives the armor break, skin slots and interior openings.
function impact(api: SceneApi): void {
  const { ctx, char, energy } = api;
  const { camera, viewCamera } = ctx.render;
  // Undo the viewmodel projection (rig.toView) before tracing on the world rig.
  const k = Math.tan(camera.fov * Math.PI / 360) / Math.tan(viewCamera.fov * Math.PI / 360);
  const toWorld = (v: THREE.Vector3) => v.clone().transformDirection(viewCamera.matrixWorldInverse)
    .multiply(new THREE.Vector3(k, k, 1)).transformDirection(camera.matrixWorld);
  const into = toWorld(line), along = toWorld(facing);
  // Match guardFrame: project the edge, keeping the bore on the plate ray.
  along.addScaledVector(into, -along.dot(into)).normalize();
  const origin = api.point('midChest', new THREE.Vector3()).addScaledVector(into, -0.55);
  const found = stabTrunkBehind(char, origin, into, 0.75, contact);
  const point = found ? contact.point.clone() : api.topOf('midChest', new THREE.Vector3());
  const bone = found ? contact.bone : HumanoidBone.chest;
  entryBone = bone;
  char.bones[bone]!.worldToLocal(localEntry.copy(point));
  api.burstStabPlates?.(point, into);
  ctx.gore.wound(char, {
    source: 'execute_katanaReversal', type: 'slash', amount: 0, force: 0,
    region: found ? contact.region : 'chest', bone, point, dir: into, vaporize: energy || undefined,
    stab: { blade: 'katana', through: true, edge: along },
  }, 1);
  if (!energy) ctx.fx.bloodStab?.(point, into);
  ctx.audio.play(energy ? 'katana_energy_sear' : 'katana_stab_hit', { position: point });
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW || t >= HIDE) return;
  const { katana } = api;
  // Once the drop starts, camera shake and ragdoll motion must not steer the hand.
  if (t <= DROP) api.toView(api.point('midChest', world), target);
  dir.copy(line);
  edge.copy(facing);
  // Close on the same guard frame that the hand solver uses once the prop is attached.
  if (t < CATCH) {
    const u = seg(t, SHOW, CATCH);
    // The spin runs ahead of the wrist and brakes into the catch.
    const turn = u + 0.78 * u * u * (1 - u);
    const angle = -Math.PI * (1 - turn);
    // Show the full length broadside at the apex, then turn back into depth.
    dir.z += 0.65 * Math.sin(Math.PI * u) ** 2;
    dir.normalize().applyAxisAngle(axis, angle);
    edge.applyAxisAngle(axis, angle);
    guard.copy(target).addScaledVector(line, -poised).lerp(start, 1 - u - 0.72 * u * u * (1 - u));
    guard.y += 1.26 * u * (1 - u) - 0.72 * (1 - seg(t, SHOW, 0.24)) ** 2;
    guard.z -= 0.26 * u * (1 - u);
    katana.flight(guard, guardFrame(dir, edge, rotation));
    // The fingers follow their own keys as each wrist meets the moving hilt.
    if (t < 0.325 || t > CATCH - 0.09) {
      const toss = t < 0.325;
      const hand = api.hand(toss ? 'L' : 'R');
      const weight = toss
        ? inOut(seg(t, SHOW, 0.22)) * (1 - inOut(seg(t, 0.26, 0.325)))
        : inOut(seg(t, CATCH - 0.09, CATCH));
      katana.flightGrip(toss ? 'gripL' : 'gripRrev', reach, wrist);
      hand.position.lerp(reach, weight);
      hand.quaternion.slerp(wrist, weight);
    }
    return;
  }
  katana.flight(null);
  const settle = seg(t, CATCH, DROP - 0.012);
  const push = seg(t, DROP, HIT);
  const stop = seg(t, HIT, STOP);
  const pull = inOut(seg(t, PULL, CLEAR));
  const lower = inOut(seg(t, CLEAR - 0.016, HIDE));
  const rebound = seg(t, STOP, PULL);
  const recoil = 0.022 * Math.sin(1.5 * Math.PI * rebound) * (1 - rebound) ** 2;
  // Match the speed on either side of impact and brake to rest at STOP.
  const distance = poised + (loaded - poised) * inOut(settle) - 0.047 * Math.sin(Math.PI * settle) * (1 - settle)
    - (loaded - tip) * push ** 2 - depth * inOut(stop)
    - contactSpeed * (STOP - HIT) * stop * (1 - stop) ** 2
    + recoil + (depth + 0.04) * pull;
  guard.copy(target).addScaledVector(line, -distance);
  // Pull clear before the elbow swings out and the point trails the wrist.
  const sweep = pull * (1 - lower);
  guard.x += 0.055 * sweep;
  guard.y += 0.065 * sweep - 0.755 * lower;
  guard.x += 0.025 * lower;
  dir.applyAxisAngle(axis, 0.66 * lower * lower);
  edge.applyAxisAngle(axis, 0.66 * lower * lower);
  // Keep the visible end on the moving surface through the camera kick.
  // Let the wrist lead out as the point clears and the camera levels.
  let visible = distance;
  if (entryBone >= 0 && t >= HIT && t < CLEAR) {
    const bone = api.char.bones[entryBone]!;
    api.toView(bone.localToWorld(world.copy(localEntry)), entryView);
    const pinned = 1 - inOut(seg(t, PULL + 0.055, CLEAR));
    const span = entryView.sub(guard).length();
    dir.lerp(entryView.normalize(), pinned * inOut(seg(t, STOP, STOP + 0.026))).normalize();
    edge.applyQuaternion(rotation.setFromUnitVectors(line, dir));
    visible = THREE.MathUtils.lerp(distance, span, pinned);
  }
  katana.pose(guard, dir, edge, 'reverse');
  katana.clip(visible < tip ? visible : null);
}

const left = { palm: [0.6, 0.4, -0.6], fingers: [0.15, 0.8, -0.5] } as const;
const right = { palm: [-0.8, 0.2, -0.4], fingers: [-0.2, 0.8, -0.6] } as const;
const scene: ExecScene = {
  id: 'katanaReversal', bodies: ['downed', 'floor'], weapons: ['sword'], blade: true,
  ground: { anchor: 'midChest' }, framing: { downed: framing, floor: framing },
  smooth: true, length: 1.49, drawAt: 1.31, killAt: HIT, fov: 76,
  camera: [
    { t: 0.2, drop: 0, pitch: 0 },
    { t: 0.4, drop: 0.042, pitch: 0.10, yaw: 0.04 },
    { t: CATCH, drop: 0.105, pitch: 0.12, yaw: 0.015 },
    { t: DROP, drop: 0.18, pitch: 0.17, yaw: 0.02, hold: true },
    { t: STOP + 0.012, drop: 0.18, pitch: 0.17, yaw: 0.02 },
    { t: STOP + 0.066, drop: 0.28, pitch: 0.096, yaw: 0.006 },
    { t: PULL, drop: 0.24, pitch: 0.105, yaw: 0.012 },
    { t: CLEAR, drop: 0.08, pitch: 0.075, yaw: 0.055 },
    { t: 1.45, drop: -framing.drop, pitch: 0, yaw: 0 },
  ],
  left: [
    { t: 0, at: { view: OUT_L }, ...left, pose: HANDS.relaxed },
    { t: 0.23, at: { view: [-0.18, -0.28, -0.45] }, ...left, pose: HANDS.hilt },
    { t: 0.28, at: { view: [-0.18, -0.19, -0.45] }, ...left, pose: HANDS.open },
    { t: 0.39, at: { view: [-0.34, -0.16, -0.47] }, ...left, pose: HANDS.relaxed },
    { t: 0.63, at: { view: OUT_L }, ...left, pose: HANDS.relaxed },
  ],
  right: [
    { t: 0, at: { view: OUT_R }, ...right, pose: HANDS.relaxed },
    { t: 0.32, at: { view: OUT_R }, ...right, pose: HANDS.relaxed },
    { t: 0.49, at: { view: [0.34, 0.02, -0.42] }, ...right, pose: HANDS.open },
    { t: CATCH, at: { view: [0.36, 0.06, -0.38] }, ...right, pose: HANDS.hilt },
    { t: HIDE, at: { view: OUT_R }, ...right, pose: HANDS.hilt },
  ],
  props: [
    { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRrev' },
    { t: HIDE, prop: 'katana', hand: 'R', show: false },
  ],
  victim: [{ t: 0.14, shape: { tremble: 0.8 }, rate: 12 }],
  cues: [
    { t: SHOW, sound: 'katana_draw' },
    { t: CATCH, sound: 'katana_guard_raise' },
    { t: HIT - 0.076, sound: 'katana_stab' },
    { t: HIT, call: 'hit' },
    { t: STOP + 0.01, shake: 0.32 },
    { t: STOP + 0.01, kick: [-0.039, 0.016] },
    { t: PULL + 0.04, call: 'pull' },
    { t: CLEAR, call: 'clear' },
    { t: CLEAR, sound: 'gear_rustle' },
  ],
  kill: { type: 'slash', region: 'chest', at: 'midChest', dir: [0, -1, 0], force: 3, over: 100 },
  contact: { t: HIT, at: 'midChest', prop: 'katana', socket: 'tip' },
  cuts: [{ from: DROP, to: STOP, thrust: true, tip: 0.40 }],
  turns: [{ from: SHOW, to: CATCH }, { from: CLEAR, to: HIDE }],
  hooks: {
    begin() { entryBone = -1; },
    frame,
    cue(api, name) {
      if (name === 'hit') impact(api);
      if (name === 'clear' && !api.energy && entryBone >= 0) {
        const at = api.char.bones[entryBone]!.localToWorld(world.copy(localEntry));
        api.ctx.fx.bloodStab?.(at, dir.set(0, -1, 0));
      }
      if (name === 'pull') api.ctx.audio.play(api.energy ? 'katana_energy_swing' : 'katana_stab_rip');
    },
    killed(api) { api.katana.blood(1); },
    end(api) { api.katana.flight(null); api.katana.clip(null); },
  },
};
export default scene;

/** Stake. Haul the point back over a fallen body, drive it home, wrench it loose and cast off the blood. */
import * as THREE from 'three';
import { CLAYMORE_SWING_PEAK } from '../../../../weapons/melee/data';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { bladePose, carryBlade } from '../../../../weapons/viewmodels/katanaKit';
import { CLAYMORE } from '../../../../weapons/viewmodels/models/greatsword';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import type { ExecScene, SceneApi } from '../scene';
import { rest, wield } from './claymoreArc';

const SHOW = 0.18, LOAD = 0.445, HIT = 0.5, STOP = 0.54, PULL = 0.74, CLEAR = 0.89, HIDE = 1.19;
// The pull has reclaimed the buried section of the blade just before 60% of its travel.
const RIP = PULL + 0.085;
const tip = CLAYMORE.guardZ - CLAYMORE.rootZ + CLAYMORE.bladeLen;
const framing = { dist: 0.9, aim: 'core', drop: 0.105 } as const;
const start = rest(1), end = rest(-1);
const pose = bladePose(), thrust = bladePose();
const world = new THREE.Vector3(), entry = new THREE.Vector3();
const contacts = new WeakMap<SceneApi, { target: THREE.Vector3; local: THREE.Vector3 }>();
const axis = new THREE.Vector3(-0.16, 0.025, -1).normalize();
const edge = new THREE.Vector3(0, -1, 0).projectOnPlane(axis).normalize();

function frame(api: SceneApi, t: number): void {
  if (t < SHOW || t >= HIDE) return;
  const { target } = contacts.get(api)!;
  if (t < HIT) api.topOf('core', target);
  api.toView(target, entry);
  const push = seg(t, LOAD, HIT);
  const bury = seg(t, HIT, STOP);
  const pull = inOut(seg(t, PULL, CLEAR));
  const twist = inOut(seg(t, STOP, PULL)) - pull;
  // Seat the point for two frames at 60 fps before the grip rebounds.
  const recoil = Math.max(0, t - STOP - 0.032);
  const ring = 0.026 * Math.sin(70 * recoil) * Math.exp(-22 * recoil) * inOut(seg(recoil, 0, 0.012));
  // 20 cm of travel into contact at the same speed as the first part of the braking stroke.
  const depth = 0.2 * push * push + 0.2 * (2 * (STOP - HIT) / (HIT - LOAD) * bury * (1 - bury) ** 2 + inOut(bury))
    - 0.325 * pull - ring;
  const distance = tip + 0.2 - depth;
  thrust.guard.copy(entry).addScaledVector(axis, -distance);
  // Break contact on the pull. Let the grip travel back with the player as the look levels,
  // instead of chasing a point that is now passing below the screen.
  const free = inOut(seg(t, PULL + 0.06, CLEAR));
  thrust.guard.lerp(world.set(0.32, -0.21, -0.39), free);
  thrust.dir.copy(axis);
  thrust.edge.copy(edge).applyAxisAngle(axis, 0.48 * twist);
  if (t < LOAD) carryBlade(pose, start, thrust, inOut(seg(t, SHOW, LOAD - 0.032)), 0.177, -0.119, 0.18);
  else carryBlade(pose, thrust, end, inOut(seg(t, CLEAR, HIDE)), 0.065, -0.115, 0.21);
  wield(api, pose, 0.48 * twist);
  api.katana.clip(distance < tip ? distance : null);
}

const stake: ExecScene = {
  id: 'claymoreStake', weapons: ['greatsword'], blade: true, smooth: true,
  bodies: ['floor', 'downed'], ground: { anchor: 'core' }, framing: { floor: framing, downed: framing },
  length: 1.36, drawAt: HIDE + 0.02, killAt: HIT, fov: 74,
  kill: { type: 'slash', region: 'chest', dir: [0, -1, 0], at: 'core', force: 5, over: 110 },
  left: [], right: [], victim: [],
  camera: [
    { t: 0.19 }, { t: 0.335, yaw: -0.065, pitch: 0.07, drop: 0.045 },
    { t: LOAD - 0.03, yaw: -0.035, pitch: 0.085, drop: 0.03, hold: true },
    { t: STOP, yaw: -0.035, pitch: 0.085, drop: 0.03 },
    { t: 0.615, yaw: -0.04, pitch: 0.034, drop: 0.09 },
    { t: PULL, yaw: -0.075, pitch: -0.015, drop: 0.105 },
    { t: CLEAR, yaw: 0.035, pitch: -0.12, drop: 0.035 }, { t: 1.33, rise: 1 },
  ],
  props: [{ t: SHOW, prop: 'claymore', hand: 'R', show: true }, { t: HIDE, prop: 'claymore', hand: 'R', show: false }],
  cuts: [{ from: LOAD, to: STOP, thrust: true, tip: 0.38 }],
  turns: [{ from: SHOW, to: LOAD }, { from: STOP, to: HIDE }],
  cues: [
    { t: SHOW, sound: 'claymore_guard_raise', at: 'player' },
    { t: HIT - CLAYMORE_SWING_PEAK.claymore_thrust - 0.033, sound: 'claymore_thrust', at: 'player', volume: 1.08 },
    { t: HIT, call: 'drive' },
    { t: HIT, sound: 'claymore_flesh_hit', at: 'core', pitch: 0.85, volume: 1.48 },
    { t: HIT, sound: 'exec_knife_stab', at: 'core', volume: 0.56, pitch: 0.83 },
    { t: HIT, sound: 'stomp_sub', at: 'player', volume: 0.95 },
    { t: HIT, shake: 0.34 }, { t: HIT, kick: [-0.045, 0.012] },
    { t: STOP, sound: 'claymore_cleave_land', at: 'core', volume: 1.05 },
    { t: PULL - 0.07, sound: 'claymore_blood_slide', at: 'player', pitch: 0.76, volume: 1.15 },
    { t: PULL + 0.07, sound: 'claymore_flesh_hit', at: 'core', pitch: 1.14, volume: 1.12 },
    { t: RIP, call: 'rip' }, { t: CLEAR - 0.04, shake: 0.17 },
    { t: CLEAR + 0.12, call: 'cast' },
  ],
  hooks: {
    begin(api) {
      contacts.set(api, { target: new THREE.Vector3(), local: new THREE.Vector3() });
      api.ctx.audio.duck(0.65, CLEAR);
    },
    frame,
    cue(api, name) {
      if (name === 'cast') { api.flick(1.05); return; }
      const { target, local } = contacts.get(api)!;
      const chest = api.char.bones[HB.chest]!;
      const { fx, gore, render } = api.ctx;
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(render.camera.quaternion);
      const into = axis.clone().applyQuaternion(render.camera.quaternion);
      if (name === 'rip') {
        // The chest can roll after the kill. Pull a second fan from the original opening as the tip clears it.
        const point = chest.localToWorld(local);
        const out = side.setY(0.9).normalize();
        fx.bloodStab?.(point, into, out);
        fx.bloodJet(point, out, 1.15);
        fx.bloodSpray?.(point, out, 1);
        return;
      }
      api.topOf('core', target);
      api.burstStabPlates?.(target, into);
      // Find the visible chest along the same line, including gear that stands proud of the body.
      const from = world.copy(target).addScaledVector(into, -0.4);
      const hit = gore.raycastCharacter?.(api.char, from, into, 0.55, true);
      const point = hit?.bone === HB.chest && hit.surface?.part === -1 ? hit.point.clone() : target;
      chest.worldToLocal(local.copy(point));
      gore.wound(api.char, {
        source: 'execute_claymoreStake', type: 'slash', region: 'chest', bone: HB.chest, point, dir: into,
        force: 0, amount: 0, stab: { blade: 'claymore', through: true, edge: edge.clone().applyQuaternion(render.camera.quaternion) },
      }, 1);
      // Keep the slower bleed on the left of the guard.
      const spray = side.negate().setY(1.15).normalize();
      fx.bloodStab?.(point, into, spray);
      fx.bloodJet(point, spray, 1.55);
      fx.bloodPuff?.(point, into, 0.85, 0.55, 'limb');
      fx.bloodSpray?.(point, into.clone().negate(), 1, true);
      gore.bleedWound?.(api.char, HB.chest, point, 3, { normal: spray, spurtPower: 1.8, duration: 0.7 });
      api.katana.blood(1);
    },
    end(api) {
      contacts.delete(api);
      api.katana.clip(null);
      api.katana.flight(null);
    },
  },
};
export default stake;

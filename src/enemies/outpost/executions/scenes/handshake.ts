/** Severance Package. The player offers a hand, he takes it, they shake on it, and the player keeps the arm. Then he is
 * hit with it so hard that the side of his head caves in and it goes round three times, the eye on that side out on its
 * stalk and the blood thrown off in a ring. The handshake is never let go: his hand stays in the
 * player's from the clasp to the toss, first with his whole arm on it (gore's `breaks.arm`), then with the torn-off one. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { BreakGore } from '../../../../gore/breaks';
import type { FacialTrauma } from '../../../../gore/facialTrauma';
import type { LimpArm } from '../../../../gore/limpArm';
import { fitFor } from '../../../../gore/stumps';
import { buildSideCrush, CRUSH_AT } from '../../../../gore/stumps/sideCrush';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type ExecScene, type SceneApi, type V3 } from '../scene';
import { guard, low, on, patchOf, slack, stripHelmet, view } from './backhand';
import { looseLive, looseOf, palmWorld, quatNear } from './headRip';

/** He starts to reach; the hands meet; the arm comes off; it lands on his face; it is thrown away; he goes down. */
export const OFFER = 0.38, CLASP = 0.56, YANK = 1.12, SLAP = 1.54, TOSS = 1.86, DROP = 2.22;
/** Whole turns of his head, and the seconds they take. A whole number: his ragdoll starts from a neck facing forward. */
export const TURNS = 3, WHIRL = 0.64;

const shake = packPose({
  thumb: [0.55, 0.3, 0.4, 0.25], index: [0.42, 0.62, 0.42, 0.04], middle: [0.5, 0.7, 0.45, 0],
  ring: [0.56, 0.74, 0.46, -0.03], pinky: [0.62, 0.76, 0.48, -0.07],
});
const crush = packPose({
  thumb: [0.75, 0.45, 0.5, 0.35], index: [0.62, 0.86, 0.55, 0.02], middle: [0.7, 0.94, 0.58, 0],
  ring: [0.76, 0.98, 0.6, -0.02], pinky: [0.8, 1, 0.62, -0.05],
});

interface Held {
  arm: LimpArm | null; from: Vector3; along: Vector3; end: Vector3; last: Vector3; palm: Vector3; vel: Vector3;
  torn: boolean; gone: boolean; neck: Quaternion; head: Quaternion; neckOut: Quaternion; headOut: Quaternion; turned: boolean;
  crush: ReturnType<typeof buildSideCrush> | null; hit: boolean; hung: boolean; turn: number; lens: boolean;
}
const runs = new WeakMap<SceneApi, Held>();
const breaksOf = (api: SceneApi): BreakGore | undefined => (api.ctx.gore as unknown as { breaks?: BreakGore }).breaks;

const P = new Vector3(), Q = new Quaternion(), D = new Vector3(), DOWN = new Vector3(), W = new Vector3(), E = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3(), v = new Vector3(), up = new Vector3(0, 1, 0), still = new Vector3();
const m0 = new Matrix4(), m1 = new Matrix4(), qFore = new Quaternion(), qUpper = new Quaternion(), qs = new Quaternion();

/** The clasp: his wrist just past the player's fingers, his palm against the player's. */
function clasp(api: SceneApi): void {
  palmWorld(api, 'R', P, Q);
  const k = api.char.rig.height / 1.85;
  D.set(0, 0, -1).applyQuaternion(Q);
  DOWN.set(1, 0, 0).applyQuaternion(Q);
  W.copy(P).addScaledVector(D, 0.075 * k).addScaledVector(a.set(0, -1, 0).applyQuaternion(Q), 0.028 * k);
}

/** Turns a bone's rest line (`rest`, elbow backward along -Z) onto the unit line `to` with the elbow's back toward `back`. */
function layBone(rest: V3, to: Vector3, back: Vector3, out: Quaternion): void {
  a.set(...rest).normalize();
  b.set(0, 0, -1).addScaledVector(a, a.z).normalize();
  m0.makeBasis(a, b, c.crossVectors(a, b));
  b.copy(back).addScaledVector(to, -back.dot(to)).normalize();
  m1.makeBasis(to, b, c.crossVectors(to, b));
  out.setFromRotationMatrix(m1.multiply(m0.transpose()));
}

/** The torn arm in the fist: the forearm stiff in the handshake, the upper arm loose at the elbow and trailing the swing. */
function wield(api: SceneApi, s: Held, t: number, dt: number): void {
  clasp(api);
  if (dt > 0) s.vel.subVectors(P, s.palm).divideScalar(dt).clampLength(0, 9);
  s.palm.copy(P);
  const bones = api.char.rig.bones;
  const fore = bones[HB.handR]!.offset, upper = bones[HB.foreArmR]!.offset;
  const l1 = Math.hypot(...upper), l2 = Math.hypot(...fore);
  // From the way it pointed as it tore off to straight out of the player's grip.
  D.lerp(s.along, 1 - inOut(seg(t, YANK, YANK + 0.14))).normalize();
  E.copy(W).addScaledVector(D, l2);
  const h = Math.min(dt, 1 / 30);
  v.subVectors(s.end, s.last).multiplyScalar(Math.exp(-7 * h));
  s.last.copy(s.end);
  s.end.add(v).y -= 14 * h * h;
  s.end.lerp(v.copy(E).addScaledVector(D, l1), 1 - Math.exp(-22 * h));
  // Never into the lens.
  const eye = api.ctx.player.eye;
  if (s.end.distanceTo(eye) < 0.3) s.end.sub(eye).setLength(0.3).add(eye);
  // Nor through him: laid over his chest and across his face, on the player's side of both.
  outside(api, E);
  D.subVectors(E, W).normalize();
  E.copy(W).addScaledVector(D, l2);
  for (let i = 0; i < 3; i++) {
    outside(api, s.end);
    s.end.sub(E).setLength(l1).add(E);
    v.lerpVectors(E, s.end, 0.5);
    outside(api, a.copy(v));
    s.end.addScaledVector(a.sub(v), 2);
  }
  // His elbow bends so far and no further, and is not wrung: the upper arm's back follows the forearm's round the bend.
  v.subVectors(s.end, E).normalize();
  const bent = v.angleTo(D);
  if (bent > BEND) v.lerpVectors(D, v, BEND / bent).normalize();
  s.end.copy(E).addScaledVector(v, l1);
  layBone(fore, a2.copy(D).negate(), DOWN, qFore);
  layBone(upper, v.negate(), DOWN.applyQuaternion(qs.setFromUnitVectors(a2, v)), qUpper);
  api.holdLimb(api.toView(E, v));
  const loose = looseOf(api);
  if (!looseLive(loose) || !loose.rag?.partFor) return;
  const f = loose.rag.partFor(HB.foreArmR), u = loose.rag.partFor(HB.upperArmR);
  f?.body.setTranslation(E, true);
  f?.body.setRotation(qFore, true);
  if (u !== f) {
    u?.body.setTranslation(s.end, true);
    u?.body.setRotation(qUpper, true);
  }
  for (const part of loose.rag.parts ?? []) {
    part.body.setLinvel(still, true);
    part.body.setAngvel(still, true);
  }
  loose.rag.poseFresh = false;
  loose.rag.drive?.();
}

/** Moves `p` off his trunk and his head, toward the player. */
function outside(api: SceneApi, p: Vector3): void {
  const k = api.char.rig.height / 1.85, bones = api.char.bones;
  const hips = bones[HB.hips], neck = bones[HB.neck], head = bones[HB.head];
  if (!hips || !neck || !head) return;
  g0.setFromMatrixPosition(hips.matrixWorld);
  g1.setFromMatrixPosition(neck.matrixWorld).sub(g0);
  g0.addScaledVector(g1, Math.min(1, Math.max(0, g2.subVectors(p, g0).dot(g1) / g1.lengthSq())));
  off(api, p, g0, TRUNK * k);
  off(api, p, head.localToWorld(g0.set(0, 0.09 * k, 0)), SKULL * k);
}
function off(api: SceneApi, p: Vector3, from: Vector3, r: number): void {
  g1.subVectors(p, from);
  if (g1.lengthSq() >= r * r) return;
  // Along the way to the player until it is on the round of it.
  g2.subVectors(api.ctx.player.eye, from).setY(0).normalize();
  const along = g1.dot(g2);
  p.addScaledVector(g2, Math.sqrt(along * along + r * r - g1.lengthSq()) - along);
}
/** Half his chest with its plate, and his head, each with half the thickness of an arm (metres on a 1.85 m man). */
const TRUNK = 0.235, SKULL = 0.135;
/** The furthest the torn arm's elbow bends, radians. */
const BEND = 1.5;
const a2 = new Vector3(), g0 = new Vector3(), g1 = new Vector3(), g2 = new Vector3();

function toss(api: SceneApi, s: Held): void {
  if (!s.torn || s.gone) return;
  s.gone = true;
  const q = api.ctx.render.camera.quaternion;
  v.set(-2.6, 1.9, -1.6).applyQuaternion(q);
  const loose = looseOf(api);
  if (looseLive(loose)) for (const part of loose.rag?.parts ?? []) {
    part.body.setLinvel(v, true);
    part.body.setAngvel(a.set(1, 2, 9).applyQuaternion(q), true);
  }
  api.holdLimb(null, v);
}

/** Radians his head has gone round `u` seconds after the slap: fastest at once, running down like a top. */
export function whirl(u: number): number {
  const x = Math.min(1, Math.max(0, u / WHIRL));
  return -TURNS * 2 * Math.PI * (1 - (1 - x) ** 2);
}

/** His neck and head as the animator had them, if this scene's turn is still on them. */
function unturn(api: SceneApi, s: Held): void {
  const neck = api.char.bones[HB.neck], head = api.char.bones[HB.head];
  if (!s.turned || !neck || !head) return;
  if (quatNear(neck.quaternion, s.neckOut)) neck.quaternion.copy(s.neck);
  if (quatNear(head.quaternion, s.headOut)) head.quaternion.copy(s.head);
  neck.updateMatrixWorld(true);
  s.turned = false;
}

function turnHead(api: SceneApi, s: Held, t: number): void {
  const neck = api.char.bones[HB.neck], head = api.char.bones[HB.head];
  if (!neck || !head) return;
  unturn(api, s);
  s.neck.copy(neck.quaternion);
  s.head.copy(head.quaternion);
  const turn = whirl(t - SLAP);
  // The neck's skin follows under half way and then slips round: further and it wrings shut.
  const part = 0.42 * Math.atan2(Math.sin(turn), Math.cos(turn));
  neck.quaternion.multiply(qs.setFromAxisAngle(up, part));
  head.quaternion.multiply(qs.setFromAxisAngle(up, turn - part));
  s.neckOut.copy(neck.quaternion);
  s.headOut.copy(head.quaternion);
  s.turned = true;
  neck.updateMatrixWorld(true);
}

/**
 * His crushed head this frame: the eye out on its stalk and the blood coming off the wound, each at the speed it is being
 * carried round. The turn since the last frame is up to a radian, so both are followed round it and not cut across.
 */
function fling(api: SceneApi, s: Held, t: number, dt: number): void {
  if (!s.crush || dt <= 0) return;
  const { head, eye } = s.crush, { fx } = api.ctx;
  const bone = api.char.bones[HB.head]!;
  head.updateWorldMatrix(true, false);
  const turn = whirl(t - SLAP), swept = turn - s.turn, rate = swept / dt;
  s.turn = turn;
  up2.set(0, 1, 0).transformDirection(bone.matrixWorld);
  c0.setFromMatrixPosition(bone.matrixWorld);
  eye.stretch = 1.1 + 0.6 * Math.min(1, Math.abs(rate) / 50);
  const n = Math.max(1, Math.ceil(Math.abs(swept) / 0.055));
  for (let i = 1; i <= n; i++) {
    // Where it was `back` radians ago.
    const back = swept * (i / n - 1);
    m1.makeRotationAxis(up2, back).setPosition(v.copy(c0).applyAxisAngle(up2, back).negate().add(c0));
    m0.multiplyMatrices(m1, head.matrixWorld);
    eye.update(m0, dt / n, api.enemy.position.y);
    if (Math.abs(swept) < 0.04) continue;
    for (let j = 0; j < 2; j++) {
      // Off the rim of the wound, and every third drop off the eye, which is further out and so faster.
      if (j && i % 2) continue;
      if (j) eye.tip(a);
      else a.copy(CRUSH_AT).multiplyScalar(1.12).add(b.set(0, 0.07 * (Math.random() - 0.5), 0.05 * (Math.random() - 0.5))).applyMatrix4(m0);
      b.subVectors(a, c0);
      v.copy(up2).multiplyScalar(rate).cross(b).multiplyScalar(0.4 + 0.45 * Math.random()).addScaledVector(b, 3);
      v.y += 0.2 + 1.1 * Math.random();
      fx.bloodJetDrop?.(a, v, 0.6 + Math.random(), api.enemy.position.y);
    }
  }
  // One of them finds the lens.
  if (!s.lens && t > SLAP + 0.12) {
    s.lens = true;
    fx.lensBlood(0.3);
  }
}
const up2 = new Vector3(), c0 = new Vector3();

/** The eye is gore's from here: it swings on as he falls. */
function letGo(api: SceneApi, s: Held): void {
  if (!s.crush) return;
  if (s.hit && !s.hung) (api.ctx.gore as unknown as { faces?: FacialTrauma }).faces?.hang(api.char, s.crush.head, s.crush.eye);
  s.hung = true;
}

// Across the view, so that both hands are seen in it: his on the near side, in the player's palm.
const offered: V3 = [0.005, -0.165, -0.4];
const flat: V3 = [-0.76, 0, 0.65], ahead: V3 = [-0.65, 0.05, -0.76];

const handshake: ExecScene = {
  id: 'handshake', bodies: ['stand', 'kneel'], smooth: true, follow: 0.06, props: [], fov: 72,
  long: true, length: 2.4, killAt: SLAP, ragdollAt: DROP, drawAt: 2.27,
  framing: {
    stand: { dist: 0.62, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.34 },
  },
  // A Brute's hand hangs under the edge of the screen, and the shake is the joke.
  allowed: f => f.headWhole && f.armL && f.type !== 'brute',
  steps: [
    // A step back to shake: at arm's length his forearm is in front of him and not in his chest.
    { t: 0, fwd: -0.1, right: 0 }, { t: CLASP - 0.06, fwd: -0.27, right: 0 }, { t: 0.92, fwd: -0.225, right: 0 }, { t: YANK - 0.06, fwd: -0.17, right: 0, hold: true },
    { t: YANK + 0.07, fwd: -0.24, right: 0.03 }, { t: 1.36, fwd: -0.24, right: 0.05, hold: true },
    { t: SLAP, fwd: -0.06, right: 0 },
    // In for a look.
    { t: SLAP + 0.24, fwd: 0.1, right: 0 }, { t: 2.12, fwd: 0.12, right: 0, hold: true }, { t: 2.38, fwd: -0.16, right: 0 },
  ],
  camera: [
    { t: 0 }, { t: 0.22, level: 0.85, pitch: -0.2 }, { t: CLASP, level: 0.85, pitch: -0.27, yaw: 0.02 },
    // The view nods along with the shake.
    { t: 0.65, level: 0.85, pitch: -0.29, yaw: 0.03 }, { t: 0.75, level: 0.85, pitch: -0.25, yaw: 0.03 }, { t: 0.85, level: 0.85, pitch: -0.285, yaw: 0.03 },
    { t: 0.95, level: 0.85, pitch: -0.245, yaw: 0.03 }, { t: YANK - 0.06, level: 0.85, pitch: -0.25, yaw: 0.04 },
    { t: YANK + 0.06, level: 0.82, pitch: -0.1, yaw: -0.13 }, { t: 1.26, level: 0.85, pitch: -0.05, yaw: -0.09 },
    { t: 1.43, level: 0.85, pitch: 0, yaw: -0.15 }, { t: SLAP, level: 0.85, pitch: -0.03, yaw: 0 },
    { t: SLAP + 0.08, level: 0.85, pitch: -0.05, yaw: 0.07 }, { t: 1.78, level: 0.86, pitch: -0.02, yaw: 0 },
    { t: DROP, level: 0.8, pitch: -0.05 }, { t: 2.34, level: 0.4, pitch: -0.2, free: 1 }, { t: 2.4, free: 1 },
  ],
  left: [
    low(0, -1), low(0.78, -1),
    // A friendly hand on the shoulder, which turns out to be there to push.
    on(0.97, 'shoulderR', [0.015, 0.05, 0.075], [0.15, -0.35, -0.92], [0.1, 0.92, -0.37], HANDS.relaxed),
    on(YANK - 0.05, 'shoulderR', [0.015, 0.045, 0.07], [0.15, -0.3, -0.94], [0.1, 0.93, -0.35], HANDS.foregrip, true),
    on(YANK, 'shoulderR', [0.015, 0.045, 0.07], [0.15, -0.3, -0.94], [0.1, 0.93, -0.35], HANDS.foregrip),
    view(YANK + 0.07, [-0.21, -0.12, -0.5], [0.3, -0.1, -0.95], [0.15, 0.9, -0.4], HANDS.open),
    low(1.42, -1),
  ],
  right: [
    low(0, 1),
    view(0.24, offered, flat, ahead, HANDS.open, true), view(CLASP - 0.06, offered, flat, ahead, HANDS.open, true),
    view(CLASP, [0, -0.165, -0.42], flat, ahead, shake),
    view(0.66, [0, -0.225, -0.41], flat, [-0.64, -0.12, -0.76], shake), view(0.76, [0, -0.105, -0.415], flat, [-0.64, 0.2, -0.74], shake),
    view(0.86, [0, -0.225, -0.41], flat, [-0.64, -0.12, -0.76], shake), view(0.96, [0, -0.115, -0.4], flat, [-0.64, 0.16, -0.75], shake),
    // It goes on a little too long, and tightens.
    view(YANK - 0.08, [0.01, -0.16, -0.36], flat, ahead, crush, true),
    view(YANK, [0.12, -0.14, -0.33], [-0.86, 0, 0.5], [-0.5, 0.08, -0.86], crush),
    view(YANK + 0.08, [0.27, -0.12, -0.26], [-1, 0.05, 0.05], [-0.22, 0.3, -0.93], crush),
    // Held up and looked at.
    view(1.29, [0.2, -0.13, -0.37], [-0.97, 0.12, -0.15], [-0.05, 0.86, -0.5], crush),
    view(1.34, [0.21, -0.12, -0.365], [-0.97, 0.12, -0.12], [0, 0.88, -0.47], crush),
    view(1.45, [0.35, 0.02, -0.28], [-0.8, 0.55, -0.1], [0.55, 0.72, -0.42], crush, true),
    view(SLAP, [0.2, -0.05, -0.38], [-0.9, 0.05, 0.42], [-0.42, 0.14, -0.9], crush),
    view(SLAP + 0.065, [-0.06, -0.08, -0.42], [-0.4, -0.05, 0.92], [-0.92, 0.04, -0.4], crush),
    view(SLAP + 0.16, [-0.16, -0.13, -0.38], [-0.3, -0.15, 0.94], [-0.93, 0.16, -0.32], crush, true),
    view(TOSS - 0.07, [-0.1, -0.15, -0.36], [-0.5, -0.2, 0.84], [-0.84, 0.3, -0.45], crush),
    view(TOSS, [-0.17, -0.09, -0.42], [-0.6, -0.1, 0.79], [-0.79, 0.35, -0.5], HANDS.open),
    low(2.23, 1),
  ],
  victim: [
    { t: 0, shape: guard },
    // Down at the hand, up at the player, down again.
    { t: 0.3, shape: { ...guard, y: -0.2, head: 0.3, tremble: 0.6 }, rate: 16 },
    { t: CLASP, shape: { ...slack, head: 0.24, bend: 0.06 }, rate: 12, pull: 0.02 },
    { t: 0.66, shape: { ...slack, head: 0.3, bend: 0.09 }, rate: 20, pull: 0.02 }, { t: 0.76, shape: { ...slack, head: -0.06, bend: 0.02 }, rate: 20, pull: 0.02 },
    { t: 0.86, shape: { ...slack, head: 0.28, bend: 0.09 }, rate: 20, pull: 0.02 }, { t: 0.96, shape: { ...slack, head: -0.04, bend: 0.02 }, rate: 20, pull: 0.02 },
    { t: YANK - 0.07, shape: { ...slack, head: 0.36, bend: 0.1, tremble: 1.5, quake: 0.5 }, rate: 22, pull: 0.03 },
    { t: YANK, shape: { ...slack, head: -0.35, bend: 0.12, roll: 0.22, x: 0.5, y: 0 }, rate: 40, pull: 0.09, yaw: 0.16 },
    { t: YANK + 0.12, shape: { ...slack, head: -0.3, bend: -0.2, roll: -0.12, x: 0.5, y: 0.1, z: 0.2, tremble: 2 }, rate: 24, pull: -0.07, yaw: -0.05 },
    // Where it was.
    { t: 1.3, shape: { ...slack, head: 0.3, turn: -1, roll: 0.05, x: 0.2, y: 0.1, z: 0.35, tremble: 2.4, breath: 2 }, rate: 15, pull: -0.04, yaw: 0 },
    { t: 1.44, shape: { ...slack, head: -0.1, turn: 0.12, y: 0.2, z: 0.35, tremble: 2.4, breath: 2 }, rate: 22, pull: -0.02 },
    { t: SLAP, shape: { ...slack, roll: 0.3, bend: -0.05, x: 0.5, y: -0.1 }, rate: 46, pull: -0.02, yaw: -0.12 },
    { t: SLAP + 0.12, shape: { ...slack, roll: 0.16, x: 0.55, y: -0.05, bend: 0.03 }, rate: 18, pull: -0.05, yaw: -0.24 },
    { t: 1.9, shape: { ...slack, roll: -0.08, bend: 0.05 }, rate: 10, pull: -0.04, yaw: -0.1 },
    { t: DROP - ROOT_STILL, shape: { ...slack, roll: 0.12, bend: 0.1, head: 0.1 }, rate: 10, pull: -0.04, yaw: -0.06 },
  ],
  cues: [
    { t: CLASP, sound: 'gear_rustle', at: 'wristR' }, { t: CLASP, sound: 'hit_punch', at: 'wristR', volume: 0.22, pitch: 1.5 },
    { t: 0.66, sound: 'gear_rustle', at: 'wristR', volume: 0.5 }, { t: 0.86, sound: 'gear_rustle', at: 'wristR', volume: 0.5 },
    { t: YANK - 0.13, sound: 'bone_crack', at: 'wristR', volume: 0.6, pitch: 1.3 }, { t: YANK - 0.1, sound: 'exec_spear_pull' },
    { t: YANK, call: 'tear' }, { t: YANK, sound: 'limb_rip', at: 'shoulderR' }, { t: YANK, sound: 'exec_head_pop', at: 'shoulderR', pitch: 0.85 },
    { t: YANK, shake: 0.4 }, { t: YANK, fov: [-4, 0.2] }, { t: YANK, blood: 'shoulderR', amount: 1.4, dir: [-0.4, 0.3, 0.9] },
    { t: YANK + 0.05, sound: 'exec_bleed_gush', at: 'shoulderR', volume: 0.7 }, { t: YANK + 0.06, sound: 'vox_scream', at: 'head', cutAt: SLAP },
    { t: SLAP - 0.09, sound: 'exec_spear_face_woosh', pitch: 0.9 }, { t: SLAP, call: 'slap' },
    { t: SLAP, sound: 'wet_slap', at: 'head' }, { t: SLAP, sound: 'fist_heavy', at: 'head', pitch: 1.15 },
    { t: SLAP, sound: 'exec_neck_snap', at: 'head' }, { t: SLAP, shake: 0.42 }, { t: SLAP, fov: [-4, 0.18] },
    { t: SLAP, blood: 'head', amount: 1.2, dir: [-1, 0.25, 0.1] }, { t: SLAP, sound: 'exec_spear_face_burst', at: 'head', volume: 0.7 },
    // One crack a turn, running down.
    { t: SLAP + 0.117, sound: 'bone_crack', at: 'head', pitch: 1.35 }, { t: SLAP + 0.27, sound: 'bone_crack', at: 'head', pitch: 1.15 },
    { t: TOSS, call: 'toss' }, { t: TOSS, sound: 'gear_rustle', at: 'player', volume: 0.6 },
    { t: SLAP + WHIRL, sound: 'bone_crack', at: 'head', pitch: 0.9 },
  ],
  hooks: {
    begin(api) {
      const fit = fitFor(api.char.archetype, api.char.rig.height / 1.85);
      runs.set(api, {
        crush: api.char.standIn ? buildSideCrush(fit, patchOf(api), api.char) : null, hit: false, hung: false, turn: 0, lens: false,
        arm: null, from: new Vector3(), along: new Vector3(), end: new Vector3(), last: new Vector3(), palm: new Vector3(), vel: new Vector3(),
        torn: false, gone: false, neck: new Quaternion(), head: new Quaternion(), neckOut: new Quaternion(), headOut: new Quaternion(), turned: false,
      });
    },
    cue(api, name) {
      const s = runs.get(api);
      if (!s) return;
      if (name === 'tear') {
        if (s.arm) {
          s.along.subVectors(s.arm.elbow, s.arm.wrist).normalize();
          s.end.copy(s.arm.shoulder);
          s.arm.settle();
          breaksOf(api)?.drop(s.arm);
          s.arm = null;
        }
        s.last.copy(s.end);
        api.sever('armR');
        s.torn = !!api.limb;
        if (api.limb) api.limb.bone = HB.foreArmR;
      } else if (name === 'slap') {
        api.silence?.();
        stripHelmet(api);
        if (!s.crush) return;
        const { char } = api;
        char.fold?.(HB.neck);
        char.standIn?.(HB.head, s.crush.head, true);
        s.hit = true;
        const out = api.bodyDir([0.9, 0.1, 0.4], a).normalize(), at = api.point('head', b).addScaledVector(out, 0.07);
        api.ctx.gore.bleedWound?.(char, HB.head, at, 2, { normal: out, zone: 'sideCrush', duration: 6 });
        api.ctx.fx.boneFlecks?.(at, out, 9);
      } else if (name === 'toss') toss(api, s);
    },
    frame(api, t, dt) {
      const s = runs.get(api);
      if (!s) return;
      if (!s.torn && t >= OFFER && t < YANK && api.enemy.alive) {
        if (!s.arm) {
          s.arm = breaksOf(api)?.arm(api.char, 'R') ?? null;
          api.point('wristR', s.from);
        }
        if (s.arm) {
          clasp(api);
          // His elbow down and out from his side.
          api.bodyDir([-0.75, -0.65, 0], s.arm.pole).normalize();
          s.arm.grip(v.lerpVectors(s.from, W, inOut(seg(t, OFFER, CLASP))));
          s.arm.update(dt);
        }
      }
      if (s.torn && !s.gone) wield(api, s, t, dt);
      if (t >= SLAP && api.enemy.alive) turnHead(api, s, t);
      else unturn(api, s);
      if (s.hit && !s.hung) fling(api, s, t, dt);
    },
    killed(api) {
      const s = runs.get(api);
      if (s) letGo(api, s);
    },
    abort(api) {
      const s = runs.get(api);
      if (!s) return;
      s.arm?.settle();
      unturn(api, s);
    },
    end(api) {
      const s = runs.get(api);
      if (!s) return;
      if (s.arm) breaksOf(api)?.drop(s.arm);
      toss(api, s);
      letGo(api, s);
      runs.delete(api);
    },
  },
  kill: { type: 'melee', region: 'head', at: 'head', dir: [-1, 0, -0.2], force: 6, over: 100, headBurst: true,
    fling: { speed: 0.9, dir: [-0.7, 0, -0.7], up: 0, spin: [-0.8, 0, 1.2] } },
};
export default handshake;

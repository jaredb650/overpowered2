/**
 * Execution `katanaDraw`, the quiet draw (docs/proposals/katana-executions.md section 7.2). The sword starts in its sheath at
 * the left hip. The thumb pushes the guard out; the player dashes 2.9 m past him on his right side, drawing as they go, and
 * one rising cut goes through him while he is still on the screen. The player stops past him, the sword out where he was,
 * and lets the shoulder settle, looking away. The blood is flicked off (scenes/katanaShake.ts). The look comes back over the left shoulder
 * while the blade goes home: its back slides across the left hand to the mouth, the point drops in, it is pushed home, click.
 * Then he splits on a slant and the halves come apart. He is alive, standing and locked from the cut to the click.
 * 2.05 s, `stand` only, the katana only.
 *
 * The file is in the order it plays, each part one function:
 *
 *   1. THE READY    (0.18 to 0.355) `readyLine`   both hands bring the sheathed sword up to the left hip; the thumb pushes
 *   2. THE DRAW     (0.355 to 0.40) `drawLine`    the sheath is turned and pulled back as the blade slides out of it
 *   3. THE CUT      (0.40 to 0.48)  `cutPose`     one arc in the slice plane, through his chest at 0.45, the edge leading
 *   4. THE STOP     (0.48 to 0.86)                the hands catch the weight and sink into the flick
 *   5. THE SHAKE    (0.86 to 1.08)                katanaShake.ts's carry, snap and stop (not its lowering)
 *   6. THE SHEATHING (1.08 to 1.50) `notoPose`    laid on the left hand, slid to the point, pushed home, click
 *   7. THE LOWERING (1.66 to 1.86)                both hands lower the sheathed sword out of the screen
 *
 * How it is made (what differs from the template, scenes/katanaRise.ts):
 *
 * - **Everything is in view space (the player's frame), because the player moves.** The sheath is a line frame (`Line`:
 *   where a seated guard sits, the way into the sheath, the edge side): the left hand is put on its mouth through the
 *   sheath's own sockets (`leftOnMouth`), and the blade, while any of it is in the sheath, is placed by `sheathLine`, so it
 *   slides along the sheath's curve and never shows through its wall.
 * - **The cut's plane is the slice plane as it will be at 0.45, read from him every frame.** The dash is known ahead (the
 *   steps), so his point at 0.45 is where he is now less the eye's travel from now to 0.45 (`contactFrame`). The look is let go
 *   from 0.38 (`free`), so that point stands still on the screen from frame to frame, and the blade lands on it at 0.45 to
 *   the millimetre whatever his size. The draw's last pose, the cut and the stop all lie in that plane (law 6); the sheath is
 *   turned into it as the blade comes out, so the blade leaves the mouth already in the cut's plane.
 * - **He turns to face where the player will be at the cut** (`FACE`), 0.24 to 0.34, as he sees it coming. The slice plane
 *   holds his front: turned so, it passes close to the eye, as the rising split's does, and the hands can be on the screen
 *   (facing straight ahead, the plane would be at the player's knees beside him).
 * - **The dash speeds up into the cut and bursts past after it** (`STEPS`, a `smooth` scene): 0.30 m by 0.45, so he is on
 *   the screen when the cut lands, through it without a check, the other 2.60 m by 0.50 and a dead stop. A straight line,
 *   2.90 m long, passing 0.62 m from his chest to the player's RIGHT (`SIDE`): he is on the player's left as they pass.
 * - **The cut strikes on the sheath side.** The blade leaves the mouth at the left hip pointing back, left and down, already
 *   in the slice plane, and swings forward and up through him early in its arc, the hands carried from right of the middle
 *   to the middle and up: one rising cut, the edge leading. The cut on him is the same as before (the same plane, the same
 *   rising way, the same split); only where the player is changed.
 * - **The look turns down the line as the dash starts** (`DASH_YAW`, to the right, 0.38 to 0.44): he is left of the middle
 *   as the player closes. It comes back over the left shoulder, the short way.
 * - **The right hand holds the hilt the plain way round from first to last** (`PLAIN`).
 * - **The cut line is drawn once, on his back, at 1.15** (gore draws only the side that faces the camera, and the line
 *   drips): what the look comes back to. He does not bleed until the split.
 * - **No slow motion, no hit-stop.**
 */
import * as THREE from 'three';
import { inOut, inQuad, outCubic, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, carryBlade, guardFrame, sheathLine, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { SAYA } from '../../../../weapons/viewmodels/models/saya';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  cameraAt, smoothAt, stepsAt, victimPoint, type Hold, type CamKey, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi,
  type SlicePlane, type StepKey, type V3, type VictimKey,
} from '../scene';
import { SHAKE, SHAKE_CALL, SWING_PEAK, shakeCue, shakeCues, shakePose, shakeTurn, swingCues } from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana and the sheath are shown, under the screen; both hands bring them up. */
export const SHOW = 0.18;
/** At the left hip, the right hand closed on the hilt. */
export const READY = 0.3;
/** The thumb pushes the guard out of the mouth (`katana_thumb`); the hands start the draw at `THUMB_OUT`. */
export const THUMB = 0.34;
export const THUMB_OUT = 0.355;
/** The dash starts after the hands. */
export const DASH = 0.38;
/** `katana_shing`: the blade running out of the mouth. */
export const SHING = 0.38;
/** The point leaves the mouth: the draw is over and the cut goes on from it. */
export const CLEAR = 0.40;
/**
 * The end of the window the blade may turn about its length in as it comes out with the sheath: the turn is over at
 * `CLEAR`, but the frame that straddles `CLEAR` is split by time between inside and outside the window by the measure, and
 * the sheath turns fastest in that last frame. The cut after `CLEAR` is one arc in one plane and turns the blade about its
 * length not at all, so one frame more takes nothing in.
 */
export const TURNED_BY = CLEAR + 1 / 60;
/** The cutting part goes through the middle of his chest. */
export const HIT = 0.45;
/** The flash across him: the last frame he is still in front of the player. */
export const FLASH = 0.44;
/** The cut is over: stopped dead, the blade still pointing where he stood. */
export const STOP = 0.48;
/** The dash is over. */
export const ARRIVE = 0.5;
/**
 * The cut's line on his back, drawn as the look starts back toward him: he faces away from the camera now, and gore draws
 * the line only where it faces the camera. Drawn late, the few drops it lets fall have not pooled under him by the reveal.
 */
export const BACK_LINE = 1.15;
/** The blood shake starts (its last two rows, the lowering and the draw, are not used). */
export const SHAKE_AT = 0.86;
/** The shake has stopped; the sheathing starts and the look starts back. */
export const LIFT = SHAKE_AT + SHAKE.drip;
/** The back of the blade lies on the left hand at the mouth. */
export const LAID = 1.2;
/** The point is at the mouth and drops in (`katana_sheath`). */
export const POINT_IN = 1.34;
/** The look is on him (he is in the middle of the screen). */
export const LOOKED = 1.4;
/** Home: the guard meets the mouth (`katana_click`). The energy blade's beam is gone by `BEAM_GONE`. */
export const HOME = 1.5;
export const BEAM_GONE = 1.48;
/** The kill: he splits. Gore's own hold (0.14 s) keeps the halves together until `PART`. */
export const KILL = 1.52;
export const PART = KILL + 0.14;
/** Both hands are under the screen with the sheathed sword; the props are hidden. */
export const LOWERED = 1.86;
export const DRAW = 1.88;
export const LENGTH = 2.05;

// ---------------------------------------------------------------------------------------------
// The dash (the stand spot's axes: metres forward, toward him at the start, and right)
// ---------------------------------------------------------------------------------------------

/** Feet to feet at the start. */
export const STAND = 1.4;
/** Metres travelled. */
export const DASH_LEN = 2.9;
/** Metres from his chest to the player's line, level with him (the plan's 0.22 put the camera 0.26 m from him). */
export const DASH_SIDE = 0.62;
/** The line turns this far left of straight at him (radians). */
export const DASH_ANGLE = Math.asin(DASH_SIDE / STAND);
/** Metres along the line by the cut: he is still on the screen, a little right of the middle. */
export const CUT_ALONG = 0.3;
const DC = Math.cos(DASH_ANGLE);
const DS = Math.sin(DASH_ANGLE);
/**
 * Which way the line goes: +1, to the player's right (owner, 2026-12-06: "I wanted you to dash to the right side"). The
 * player runs past on the right of him as they face him; he is on the player's left as they pass.
 */
export const SIDE = 1;
export const STEPS: readonly StepKey[] = [
  { t: DASH, fwd: 0, right: 0, hold: true },
  // Speeding up into the cut and through it without a check (the scene is `smooth`), the burst past him, a dead stop.
  { t: HIT, fwd: CUT_ALONG * DC, right: SIDE * CUT_ALONG * DS },
  { t: ARRIVE, fwd: DASH_LEN * DC, right: SIDE * DASH_LEN * DS, hold: 'dead' },
];
/** How far he stands back after his flinch (his key's `pull`). */
export const FLINCH = 0.05;
/**
 * Radians he turns (his front to the screen's left, toward the line) to face where the player's eye will be at the cut.
 * The core turns his root by exactly this; the slice plane holds his front, so the plane faces the player at the cut.
 */
export const FACE = SIDE * Math.atan2(CUT_ALONG * DS, STAND + FLINCH - CUT_ALONG * DC);

// ---------------------------------------------------------------------------------------------
// The planes (his body axes: x his left, y up, z his front)
// ---------------------------------------------------------------------------------------------

/**
 * Degrees the slice rises across him, toward his left. The plan's normal [0.81, -0.58, 0] is 54 degrees: at a sword's
 * reach beside him that plane is at the player's knees, and a blade in it bends the right wrist 150 degrees and more (its
 * edge faces up and back at the player). The plan's own cut "rises 15 degrees". Built in between: still a clear slant.
 */
export const SLANT = 36;
const sl = (SLANT * Math.PI) / 180;
/**
 * The slice: from low on his right side up to his left shoulder; seen from the front the line `/`, from behind `\`.
 * Through his spine, 10 cm under the middle of his chest.
 */
export const SLICE: SlicePlane = { at: 'sternum', off: [0, -0.25, -0.14], normal: [Math.sin(sl), -Math.cos(sl), 0] };
const FRONT: V3 = [0, 0, 1];

// ---------------------------------------------------------------------------------------------
// The katana and the sheath (models/sword.ts, models/saya.ts; katanaDraw.test.ts holds these to the real models)
// ---------------------------------------------------------------------------------------------

/** The cutting part (socket `mono`) from the guard: metres along the blade, and metres toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** The point from the guard, along the blade. */
export const TIP_ALONG = 0.8687;
/** Drawn this far, the whole blade is out of the mouth. */
export const CLEAR_DRAWN = TIP_ALONG + 0.012;
/** Metres the thumb pushes the guard out. */
export const THUMB_PUSH = 0.02;
/** The right hand the plain way round on the hilt (`gripR`) from first to last: every edge here faces up, away or across. */
/**
 * The right hand holds the hilt the plain way round (`gripR`) from the first frame to the last: with the cut on the sheath
 * side every pose of the draw, the cut, the shake and the sheathing keeps that wrist at 31 degrees or less, so it never turns
 * over on the hilt.
 */
export const PLAIN: KatanaTurn = { R: false };

// ---------------------------------------------------------------------------------------------
// Line frames: the sheath (where a seated guard sits, the way into it, its edge side), view space
// ---------------------------------------------------------------------------------------------

export interface Line {
  readonly p: THREE.Vector3;
  readonly d: THREE.Vector3;
  readonly e: THREE.Vector3;
}
export const line = (): Line => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), e: new THREE.Vector3() });
function setLine(out: Line, p: readonly number[], d: readonly number[], up: readonly number[]): Line {
  out.p.set(p[0]!, p[1]!, p[2]!);
  out.d.set(d[0]!, d[1]!, d[2]!).normalize();
  // The edge side: `up` made square to the line.
  out.e.set(up[0]!, up[1]!, up[2]!);
  out.e.addScaledVector(out.d, -out.d.dot(out.e)).normalize();
  return out;
}
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
/** Between two line frames, `u` of the way: the place on a straight line, the turn on the shortest way. */
export function blendLine(out: Line, a: Line, b: Line, u: number): Line {
  out.p.lerpVectors(a.p, b.p, u);
  guardFrame(a.d, a.e, _qa);
  guardFrame(b.d, b.e, _qb);
  _qa.slerp(_qb, u);
  out.d.set(0, 0, -1).applyQuaternion(_qa);
  out.e.set(0, -1, 0).applyQuaternion(_qa);
  return out;
}
export const copyLine = (out: Line, a: Line): Line => (out.p.copy(a.p), out.d.copy(a.d), out.e.copy(a.e), out);

/**
 * At the left hip, edge up: the mouth low on the left of the screen, the sheath running back and down past the left edge
 * (its far end behind the eye), the hilt pointing forward and a little right, at him. Start values of the plan's table.
 */
export const HIP = setLine(line(), [-0.1, -0.16, -0.42], [-0.6, -0.15, 0.89], [0, 1, 0]);
/** Under the screen, where both hands bring the sheathed sword up from. */
export const LOW = setLine(line(), [-0.1, -0.62, -0.36], [-0.6, -0.15, 0.89], [0, 1, 0]);
/** After the draw the empty sheath is held at the hip, mostly under the screen, the hand still on its mouth. */
export const REST = setLine(line(), [-0.3, -0.42, -0.24], [-0.42, -0.5, 0.76], [0, 1, 0]);
/** The sheathing: the mouth brought up and forward and turned to the right; the sheath runs left, down and back from it. */
export const NOTO = setLine(line(), [-0.38, -0.25, -0.42], [-0.97, -0.2, 0.1], [0, 1, 0]);
/** Metres the left hand holds the sheath back as the blade is laid on it, and slides it forward past `NOTO` to meet the guard. */
export const NOTO_BACK = 0.03;
export const NOTO_FWD = 0.1;
/** Where the hands lower the sheathed sword to: under the screen. */
export const DOWN = new THREE.Vector3(0.12, -0.42, 0);

// ---------------------------------------------------------------------------------------------
// The contact frame: the slice plane at the cut, in this frame's view space
// ---------------------------------------------------------------------------------------------

/** The plane as it will be at `HIT`: its point on him (`P`), its normal (`N`), toward him level (`L`), up in it (`U`). */
export interface Contact {
  readonly P: THREE.Vector3;
  readonly N: THREE.Vector3;
  readonly L: THREE.Vector3;
  readonly U: THREE.Vector3;
}
export const contact = (): Contact => ({ P: new THREE.Vector3(), N: new THREE.Vector3(), L: new THREE.Vector3(), U: new THREE.Vector3() });

/**
 * The plane's own axes from its normal and his front (both view space, any length): `L` is his front reversed (toward him),
 * `U` the plane's way up (up and to his left), `N` made to give `L x U = N`, so angles from `L` toward `U` turn about `N`.
 */
export function planeAxes(c: Contact, normal: THREE.Vector3, front: THREE.Vector3): Contact {
  c.L.copy(front).negate();
  c.N.copy(normal).normalize();
  c.L.addScaledVector(c.N, -c.L.dot(c.N)).normalize();
  c.U.crossVectors(c.N, c.L).normalize();
  if (c.U.y < 0) c.U.negate();
  c.N.crossVectors(c.L, c.U);
  return c;
}

/** In the plane: the blade at `th` radians from pointing at him (`L`) toward up and to his left (`U`), and its edge leading. */
export function inPlane(c: Contact, th: number, dir: THREE.Vector3, edge: THREE.Vector3): void {
  const co = Math.cos(th), si = Math.sin(th);
  dir.copy(c.L).multiplyScalar(co).addScaledVector(c.U, si);
  edge.copy(c.L).multiplyScalar(-si).addScaledVector(c.U, co);
}

// ---------------------------------------------------------------------------------------------
// The blade's keys in the plane (a: metres along L, b: metres along U, from the foot of the eye on the plane)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;
export interface PlaneKey { a: number; b: number; th: number }
/**
 * The draw's end, where the blade leaves the mouth: the right hand at (`CLEAR_A`, `CLEAR_B`) in the plane, the blade (and the
 * sheath it has just left) pointing left and down in the plane (`CLEAR_TH`): the arms spread wide, the sheath's mouth at the
 * left hip, the blade across the screen on the slant. The cut swings on from there.
 */
export const CLEAR_TH = rad(-80);
export const CLEAR_A = 0.36;
export const CLEAR_B = -0.026;
/** The blade's angle as the cutting part goes through his chest, and at the stop. */
export const HIT_TH = rad(-35);
export const STOP_TH = rad(-15);
/** The stop: metres the guard travels on from the hit (along L, along U). */
export const STOP_ON: readonly [number, number] = [0, 0.12];

/** The foot of the eye on the plane, and plane coordinates (the eye is the origin of view space). */
const _O = new THREE.Vector3();
function foot(c: Contact): void {
  _O.copy(c.N).multiplyScalar(c.N.dot(c.P));
}
const aOf = (c: Contact, p: THREE.Vector3): number => (p.x - _O.x) * c.L.x + (p.y - _O.y) * c.L.y + (p.z - _O.z) * c.L.z;
const bOf = (c: Contact, p: THREE.Vector3): number => (p.x - _O.x) * c.U.x + (p.y - _O.y) * c.U.y + (p.z - _O.z) * c.U.z;
const at = (c: Contact, a: number, b: number, out: THREE.Vector3): THREE.Vector3 => out.copy(_O).addScaledVector(c.L, a).addScaledVector(c.U, b);

const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
/** The draw's end line frame: the sheath in the plane, its mouth at the left hip. */
export function clearLine(out: Line, c: Contact): Line {
  foot(c);
  inPlane(c, CLEAR_TH, out.d, out.e);
  at(c, CLEAR_A, CLEAR_B, out.p).addScaledVector(out.d, CLEAR_DRAWN);
  return out;
}

const _k0: PlaneKey = { a: 0, b: 0, th: 0 };
const _k1: PlaneKey = { a: 0, b: 0, th: 0 };
const _k2: PlaneKey = { a: 0, b: 0, th: 0 };
const _g = new THREE.Vector3();
/** The three keys of the cut, from the plane: where the blade leaves the mouth, the hit (exact, from his point), the stop. */
function cutKeys(c: Contact, clear: BladePose): void {
  foot(c);
  _k0.a = aOf(c, clear.guard);
  _k0.b = bOf(c, clear.guard);
  _k0.th = Math.atan2(clear.dir.dot(c.U), clear.dir.dot(c.L));
  inPlane(c, HIT_TH, _d, _e);
  _g.copy(c.P).addScaledVector(_d, -MONO_ALONG).addScaledVector(_e, -MONO_EDGE);
  _k1.a = aOf(c, _g);
  _k1.b = bOf(c, _g);
  _k1.th = HIT_TH;
  _k2.a = _k1.a + STOP_ON[0];
  _k2.b = _k1.b + STOP_ON[1];
  _k2.th = STOP_TH;
}

/**
 * A value through three keys at `CLEAR`, `HIT` and `STOP`: a smooth curve that leaves the first already moving (the blade
 * comes out of the mouth at speed), never overshoots, and arrives at the last still moving (the cut stops dead).
 */
export function through(t: number, v0: number, v1: number, v2: number, m0 = NaN): number {
  if (t <= CLEAR) return v0;
  if (t >= STOP) return v2;
  const h0 = HIT - CLEAR, h1 = STOP - HIT;
  const d0 = (v1 - v0) / h0, d1 = (v2 - v1) / h1;
  const m = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  // Leaving the first key at the speed it came in with (`m0`: the draw's own, so the blade does not check as it leaves the
  // mouth), held to what cannot carry it past the hit; at the first slope when not given.
  const s0 = Number.isNaN(m0) ? d0 : d0 === 0 ? 0 : Math.min(3, Math.max(0, m0 / d0)) * d0;
  if (t < HIT) return hermite((t - CLEAR) / h0, h0, v0, v1, s0, m);
  return hermite((t - HIT) / h1, h1, v1, v2, m, d1);
}
function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

// ---------------------------------------------------------------------------------------------
// The poses, by part (pure: the same time and contact frame give the same pose)
// ---------------------------------------------------------------------------------------------

/** How far the blade is out of the sheath (0 seated) from the ready to the end of the draw. */
export function drawnAt(t: number): number {
  if (t < THUMB) return 0;
  if (t < THUMB_OUT) return THUMB_PUSH * inOut(seg(t, THUMB, THUMB_OUT));
  // Build speed as the sheath turns, keeping the sword hand in reach.
  return THUMB_PUSH + (CLEAR_DRAWN - THUMB_PUSH) * DRAW_EASE(seg(t, THUMB_OUT, CLEAR));
}

const DRAW_EASE = (u: number): number => u * (0.8 + 0.2 * u);
/** Metres the left hand pulls the sheath back during the draw. */
export const SAYA_BIKI = 0.2;
const LINE_EASE = (u: number): number => inOut(seg(u, 0.36, 0.9));

/** 1. THE READY: the sheath from under the screen to the hip (0.18 to 0.30), then held. */
export function readyLine(out: Line, t: number): Line {
  return blendLine(out, LOW, HIP, outQuad(seg(t, SHOW, READY)));
}

const _cl = line();
/** 2. THE DRAW: the sheath turned into the cut's plane and pulled back to the hip as the blade slides out. */
export function drawLine(out: Line, t: number, c: Contact): Line {
  // Lead with the elbow. Finish turning the sheath onto the plane before
  // the tip clears, so the last part of the draw is already a rising arc.
  const u = seg(t, THUMB_OUT, CLEAR);
  const into = inOut(seg(u, 0.52, 0.90));
  const lead = into * (CLEAR - t) / (HIT - CLEAR);
  foot(c);
  inPlane(c, CLEAR_TH - (HIT_TH - CLEAR_TH) * 1.5 * lead, _cl.d, _cl.e);
  at(c, CLEAR_A, CLEAR_B + 0.09 * lead, _cl.p).addScaledVector(_cl.d, CLEAR_DRAWN + (drawnAt(t) - CLEAR_DRAWN) * into);
  blendLine(out, HIP, _cl, LINE_EASE(u));
  // The left hand pulls the sheath back along its own line as the blade comes out (gone again by the end of the turn).
  out.p.addScaledVector(out.d, SAYA_BIKI * Math.sin(Math.PI * inOut(u)));
  return out;
}

/** After the draw: the empty sheath carried to its rest at the hip, then held still. */
export function restLine(out: Line, t: number, c: Contact): Line {
  clearLine(_cl, c);
  // Carried on from the way it was going as the blade left it, slowing into its rest (no check at `CLEAR`).
  return blendLine(out, _cl, REST, outCubic(seg(t, CLEAR, 0.62)));
}

const _clearPose = bladePose();
const _lq = new THREE.Quaternion();
/** The blade at the end of the draw: out of the sheath's mouth along its curve. */
function clearPose(c: Contact): BladePose {
  clearLine(_cl, c);
  guardFrame(_cl.d, _cl.e, _lq);
  return sheathLine(_clearPose, _cl.p, _lq, CLEAR_DRAWN);
}

/** 3. THE CUT: from where the blade left the mouth, through his chest at `HIT`, to the stop. */
export function cutPose(out: BladePose, t: number, c: Contact, key?: PlaneKey): BladePose {
  cutKeys(c, clearPose(c));
  drawSpeed(c);
  const a = through(t, _k0.a, _k1.a, _k2.a, _m0.a);
  const b = through(t, _k0.b, _k1.b, _k2.b, _m0.b);
  const th = through(t, _k0.th, _k1.th, _k2.th, _m0.th);
  if (key) {
    key.a = a;
    key.b = b;
    key.th = th;
  }
  at(c, a, b, out.guard);
  inPlane(c, th, out.dir, out.edge);
  return out;
}

const _m0: PlaneKey = { a: 0, b: 0, th: 0 };
const _dl = line();
const _dp = bladePose();
/**
 * How fast the blade is going in the plane's own numbers as it leaves the mouth (into `_m0`, per second): the draw's pose
 * a hundredth of a second before `CLEAR` against its pose at `CLEAR`.
 */
function drawSpeed(c: Contact): void {
  const h = 0.004;
  drawLine(_dl, CLEAR - h, c);
  onLine(_dp, _dl, drawnAt(CLEAR - h));
  foot(c);
  _m0.a = (_k0.a - aOf(c, _dp.guard)) / h;
  _m0.b = (_k0.b - bOf(c, _dp.guard)) / h;
  _m0.th = wrap(_k0.th - Math.atan2(_dp.dir.dot(c.U), _dp.dir.dot(c.L))) / h;
}
const wrap = (x: number): number => Math.atan2(Math.sin(x), Math.cos(x));

/** The blade along a line frame, `drawn` metres out of it. */
export function onLine(out: BladePose, l: Line, drawn: number): BladePose {
  guardFrame(l.d, l.e, _lq);
  return sheathLine(out, l.p, _lq, drawn);
}

/**
 * 6. THE SHEATHING, the sheath's line frame (the left hand on its mouth) at `t` from `LIFT` on: brought up and turned to
 * the right (to `LAID`), slid forward along its line all the way to meet the guard (`MOUTH_KEYS`, to `HOME`), held,
 * lowered (from `PART` to `LOWERED`).
 */
export function notoLine(out: Line, t: number, from: Line): Line {
  // The mouth's way along its own line, on one smooth curve: drawn back to meet the point, then forward to meet the guard,
  // stopping dead at the click. Until `LAID` it is carried from where it rested onto that curve (no check at `LAID`).
  copyLine(out, NOTO);
  out.p.addScaledVector(NOTO.d, smoothAt(MOUTH_KEYS, t, keyV));
  if (t < LAID) blendLine(out, from, out, inOut(seg(t, LIFT, LAID)));
  if (t > PART) out.p.addScaledVector(DOWN, inQuad(seg(t, PART, LOWERED)));
  return out;
}

/** A key of one of the sheathing's own smooth channels (scene.ts `smoothAt`). */
interface ChannelKey { t: number; v: number; hold?: Hold }
const keyV = (k: ChannelKey): number => k.v;

/** Metres the blade's line is lifted off the sheath's while it lies across the hand (its back on the web, the edge up). */
export const WEB_LIFT = 0.05;
/** Radians the blade lies open from the sheath's line at `LAID`; it closes to 0 as the point comes to the mouth. */
export const LAID_OPEN = rad(16);
/** The point stops this far short of the mouth, lifted, then drops in between `DROP_AT` and `POINT_IN`. */
export const SHORT = 0.012;
export const DROP_AT = POINT_IN - 0.025;
/** Metres from the guard to where the blade lies on the hand at `LAID`. */
export const LAID_AT = 0.15;

const _ax = new THREE.Vector3();
/**
 * The sheathing's channels, each one smooth curve through its keys (no stop at a key but where it turns back or is told to):
 * the guard's distance back from the web along the blade (`GUARD_KEYS`: it lies on the hand near the guard, slides out
 * until the point is just short of the mouth, where it turns back, and goes home, stopping dead at the click; the energy
 * blade's hilt is home at `BEAM_GONE`), the blade's lift off the sheath's line and its angle open from it.
 */
const guardKeys = (home: number): ChannelKey[] => [
  { t: LIFT, v: 0 },
  { t: LAID, v: LAID_AT },
  { t: DROP_AT, v: TIP_ALONG + SHORT },
  { t: POINT_IN, v: TIP_ALONG },
  { t: home, v: 0, hold: 'dead' },
];
export const GUARD_KEYS: readonly ChannelKey[] = guardKeys(HOME);
export const GUARD_KEYS_ENERGY: readonly ChannelKey[] = guardKeys(BEAM_GONE);
export const LIFT_KEYS: readonly ChannelKey[] = [{ t: LIFT, v: WEB_LIFT }, { t: DROP_AT, v: WEB_LIFT }, { t: POINT_IN, v: 0 }];
export const OPEN_KEYS: readonly ChannelKey[] = [{ t: LIFT, v: LAID_OPEN }, { t: LAID, v: LAID_OPEN }, { t: DROP_AT, v: 0 }];
/**
 * The mouth along its own line from `NOTO` (+ back toward the sheath's end): held back as the blade is laid on the hand,
 * slid forward all the way to meet the guard at the click, one way only (a hand that pulled back and then pushed would
 * have to stop between).
 */
export const MOUTH_KEYS: readonly ChannelKey[] = [
  { t: LIFT, v: NOTO_BACK + 0.02 }, { t: LAID, v: NOTO_BACK }, { t: POINT_IN, v: 0 }, { t: HOME, v: -NOTO_FWD, hold: 'dead' },
];

/** How far the blade is out of the sheath from `POINT_IN` (the guard's distance back from the mouth). */
export function homeDrawn(t: number, until = HOME): number {
  return smoothAt(until === HOME ? GUARD_KEYS : GUARD_KEYS_ENERGY, Math.max(t, POINT_IN), keyV);
}

/**
 * 6. THE SHEATHING, the blade, from `LAID` on: its back on the left hand at the mouth, slid along its own length until the
 * point is at the mouth (`POINT_IN`), then home along the sheath's curve (`HOME`). `l` is the sheath this frame.
 */
export function notoPose(out: BladePose, t: number, l: Line, until = HOME): BladePose {
  if (t >= POINT_IN) return onLine(out, l, homeDrawn(t, until));
  // Slid along its own length on the web, lifted clear of the sheath, closing on its line, until the point is just short
  // of the mouth (`DROP_AT`); then the point drops into the mouth. No part of it is ever past the mouth off the slot.
  const lift = smoothAt(LIFT_KEYS, t, keyV);
  const open = smoothAt(OPEN_KEYS, t, keyV);
  const s = smoothAt(until === HOME ? GUARD_KEYS : GUARD_KEYS_ENERGY, t, keyV);
  // The blade's line: the sheath's, opened about the axis square to it and the edge side (no roll about its own length).
  _ax.crossVectors(l.d, l.e).normalize();
  out.dir.copy(l.d).applyAxisAngle(_ax, open);
  out.edge.copy(l.e).applyAxisAngle(_ax, open);
  out.guard.copy(l.p).addScaledVector(l.e, lift).addScaledVector(out.dir, -s);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

/** The stand spot's forward and right in the world, read while he still faces the player. */
const _fwdW = new THREE.Vector3();
const _rightW = new THREE.Vector3();
let axesRead = false;
const _st0 = new THREE.Vector3();
const _st1 = new THREE.Vector3();
const _cam0 = new THREE.Vector3();
const _cam1 = new THREE.Vector3();
const _Pw = new THREE.Vector3();
const _Nw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
const _q = new THREE.Vector3();
const _r = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _eye = new THREE.Vector3();
const _v = new THREE.Vector3();

/**
 * The slice plane as it will be at `HIT`, in this frame's view space (into `out`): his point now, less the eye's travel
 * from now to `HIT` (the steps and the camera's drop, both known ahead). His axes are read as he stands; from 0.34 he is
 * turned to `FACE` and they do not change.
 */
export function contactFrame(api: SceneApi, scene: ExecScene, t: number, out: Contact): Contact {
  victimPoint(api.char, SLICE.at, SLICE.off, _Pw);
  // The eye's travel from now to HIT (world), and the look's turn about the upright from now to HIT.
  stepsAt(scene, t, _st0);
  stepsAt(scene, HIT, _st1);
  cameraAt(scene, t, _cam0);
  cameraAt(scene, HIT, _cam1);
  _q.copy(_fwdW).multiplyScalar(_st1.x - _st0.x).addScaledVector(_rightW, _st1.z - _st0.z);
  _q.y -= _cam1.z - _cam0.z;
  const turn = _cam1.x - _cam0.x;
  _eye.setFromMatrixPosition(api.ctx.render.camera.matrixWorld);
  // Seen from the eye where it will be, turned as it will be: the world turned the other way about the eye, as seen now.
  const ahead = (w: THREE.Vector3, out3: THREE.Vector3): THREE.Vector3 =>
    api.toView(_v.copy(w).sub(_q).sub(_eye).applyAxisAngle(_up, -turn).add(_eye), out3);
  ahead(_Pw, out.P);
  // Directions into that view.
  api.bodyDir(SLICE.normal, _Nw);
  api.bodyDir(FRONT, _Fw);
  ahead(_r.copy(_Pw), _r);
  ahead(_s.copy(_Pw).add(_Nw), _s).sub(_r);
  ahead(_Nw.copy(_Pw).add(_Fw), _Nw).sub(_r);
  return planeAxes(out, _s, _Nw);
}

/**
 * Reads the stand spot's axes from the look, flattened, after the glide and before any camera key turns it (the core
 * carries the player along the steps on the yaw it aimed at him with at the stand spot).
 */
const _cf = new THREE.Vector3();
function readAxes(api: SceneApi): void {
  _cf.set(0, 0, -1).transformDirection(api.ctx.render.camera.matrixWorld);
  _fwdW.set(_cf.x, 0, _cf.z).normalize();
  _rightW.set(-_fwdW.z, 0, _fwdW.x);
  axesRead = true;
}

/** The left wrist on the sheath's mouth, from the sheath's line frame (through the sheath's own sockets). */
const _M = new THREE.Matrix4();
const _I = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _sc = new THREE.Vector3();
let mouthFromLine: THREE.Matrix4 | null = null;
/** Places a left hand target onto the sheath's mouth socket from its line frame `l`. */
export function placeLeftOnMouth(
  sheathModel: { readonly sockets?: { readonly line?: THREE.Object3D; readonly mouth?: THREE.Object3D } } | undefined,
  handL: { readonly position: THREE.Vector3; readonly quaternion: THREE.Quaternion },
  l: Line,
): void {
  if (!mouthFromLine) {
    const ln = sheathModel?.sockets?.line;
    const mo = sheathModel?.sockets?.mouth;
    if (!ln || !mo) return;
    ln.updateMatrix();
    mo.updateMatrix();
    // Wrist = line frame x inverse(line socket in the sheath) x mouth socket in the sheath.
    mouthFromLine = new THREE.Matrix4().copy(ln.matrix).invert().multiply(mo.matrix);
  }
  guardFrame(l.d, l.e, _lq);
  _M.compose(l.p, _lq, _one).multiply(_I.copy(mouthFromLine));
  _M.decompose(handL.position, handL.quaternion, _sc);
}

function leftOnMouth(api: SceneApi, l: Line): void {
  placeLeftOnMouth(api.prop('sheath') as ReturnType<SceneApi['prop']> | undefined, api.hand('L'), l);
}

const _c = contact();
const _pose = bladePose();
const _line = line();
/** The stop's pose (view space), held from `STOP`; the shake starts from it. */
const _stopPose = bladePose();
let stopped = false;
/** The sheath where the shake left it, and the blade where the shake stopped: the sheathing starts from both. */
const _restAt = line();
const _shakeEnd = bladePose();
const _laid = bladePose();
let laidFrom = false;

function begin(api: SceneApi): void {
  axesRead = false;
  stopped = false;
  laidFrom = false;
  mouthFromLine = null;
  api.katana.clip(null);
  api.katana.trail(false);
  if (api.energy) api.katana.beam(0);
}

/** The pose of the sheath (`_line`) and the blade (`_pose`) at `t`; false once both are put away. */
function posesAt(api: SceneApi, t: number): void {
  if (t < THUMB_OUT) {
    readyLine(_line, t);
    onLine(_pose, _line, drawnAt(t));
    return;
  }
  if (t < CLEAR) {
    drawLine(_line, t, _c);
    onLine(_pose, _line, drawnAt(t));
    return;
  }
  restLine(_line, t, _c);
  if (t < STOP || !stopped) {
    cutPose(_pose, Math.min(t, STOP), _c);
    if (t >= STOP) {
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      stopped = true;
    }
    return;
  }
  if (t < SHAKE_AT) {
    copyPose(_pose, _stopPose);
    // Shoulder catches up after the dash. Release the elbow into the flick.
    const age = t - STOP;
    _pose.guard.x += 0.044 * Math.sin(23 * age) * Math.exp(-age * 11);
    _pose.guard.y -= 0.055 * inOut(seg(t, STOP, SHAKE_AT));
    return;
  }
  if (t < LIFT) {
    copyPose(_shakeEnd, _stopPose);
    _shakeEnd.guard.y -= 0.055;
    shakePose(_pose, t - SHAKE_AT, _shakeEnd, false);
    return;
  }
  // 6. THE SHEATHING: from where the shake stopped, the sheath from its rest.
  if (!laidFrom) {
    shakePose(_shakeEnd, SHAKE.drip, _stopPose, false);
    restLine(_restAt, 0.62, _c);
    laidFrom = true;
  }
  notoLine(_line, t, _restAt);
  if (t < LAID) {
    // Carried from the shake's stop onto the left hand, where the slide is already under way (no check at `LAID`).
    // The slide on the sheath where it is going (`NOTO`, drawn along its line), not where the left hand has it yet: the blade
    // is laid on the sheath's place as the hand brings it there.
    copyLine(_cl, NOTO).p.addScaledVector(NOTO.d, smoothAt(MOUTH_KEYS, t, keyV));
    notoPose(_laid, t, _cl, api.energy ? BEAM_GONE : HOME);
    const u = seg(t, LIFT, LAID);
    carryBlade(_pose, _shakeEnd, _laid, inOut(u), 0.035, -0.03, 0.07);
    return;
  }
  notoPose(_pose, t, _line, api.energy ? BEAM_GONE : HOME);
}

const copyPose = (out: BladePose, a: BladePose): void => {
  out.guard.copy(a.guard);
  out.dir.copy(a.dir);
  out.edge.copy(a.edge);
};

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  if (!axesRead || t < 0.3) readAxes(api);
  // The plane at the cut is read until the cut is over; after that the blade is held in the player's frame.
  if (t <= HIT) contactFrame(api, scene, t, _c);
  posesAt(api, t);
  api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
  leftOnMouth(api, _line);
  if (api.energy) {
    // No sheath: the beam is off until the draw, snaps on as the hilt leaves the left hand, and shortens back into the
    // hilt as it goes home (its point stays at the left hand).
    if (t < SHING) api.katana.beam(0);
    else if (t < CLEAR) api.katana.beam(inOut(seg(t, SHING, CLEAR - 0.005)));
    else if (t < POINT_IN) api.katana.beam(1);
    else api.katana.beam(homeDrawn(t, BEAM_GONE) / TIP_ALONG);
  }
}

// ---------------------------------------------------------------------------------------------
// Cues
// ---------------------------------------------------------------------------------------------

/** The energy blade's sparks. */
const SPARK = 0x8fe6ff;
const CALL = {
  thumb: 'draw:thumb', dash: 'draw:dash', shing: 'draw:shing', swing: 'draw:swing', hit: 'draw:hit', chop: 'draw:chop',
  stop: 'draw:stop', backLine: 'draw:backLine', trailOff: 'draw:trailOff', lay: 'draw:lay', sheath: 'draw:sheath',
  precut: 'draw:precut', home: 'draw:home', part: 'draw:part', rustle: 'draw:rustle', drip: 'draw:drip', split: 'draw:split',
} as const;
/**
 * Seconds the cut's sword whoosh peaks before `HIT` (0.45 s): ahead of the meteor chop so the chop cannot bury it
 * (copying katanaDisarm.ts's `SWING_LEAD` + `BRIGHT` approach).
 */
export const SWING_LEAD = 0.055;
export const SWING_VOLUME = 1.4;
/**
 * Bright, airy air-cut layer over `katana_swing_light` (`katana_cleave_air`: bright 1241 Hz centroid, peaking ~0.05 s in),
 * timed to peak at `HIT - SWING_LEAD` (0.395 s, 0.055 s before `HIT`).
 */
export const BRIGHT = { id: 'katana_cleave_air', peak: SWING_PEAK.katana_cleave, volume: 3.0 } as const;
/**
 * The cut's heavy impact chop (`HIT`, 0.45 s; owner, 2026-12-06: "a meteor chop sound" on the first slice through him):
 * stacked in `audio/catalog.ts` from `katana_sever`, `sword_flesh` (0.74 pitch), `stomp_sub` and pitched-down `impact_metal`.
 */
export const CHOP_SOUND = 'katana_meteor_chop';
/**
 * The kill's sound (owner, 2026-12-06: "a big dismemberment type sound, kind of like the beheading"): the owner's beheading
 * with the slice-in-two inside it (`katana_split_full`, audio/catalog.ts), the loudest thing in the scene as he splits, just
 * after the click home.
 */
export const SPLIT_SOUND = 'katana_split_full';
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [
  'katana_thumb', 'blade_dash', 'katana_shing', 'lance_plasma', 'flesh_slice', CHOP_SOUND, 'gear_rustle', 'katana_sheath',
  'katana_click', 'katana_energy_off', 'blood_spray_jet', 'blood_drip', SPLIT_SOUND,
];
/** The way the blade goes through him, his body axes: up, to his left, back (the plan's). */
const CUT_DIR: V3 = [0.5, 0.5, -0.7];
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/** A sound at the player (the sword is in the player's hands, not at him). */
function here(api: SceneApi, id: string, volume?: number, pitch?: number): void {
  api.ctx.audio.play(id, { position: api.ctx.player.eye, volume, pitch });
}

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.thumb:
      // The energy blade has no sheath to push the guard out of.
      if (!energy) here(api, 'katana_thumb');
      break;
    case CALL.dash:
      // The dash: streaks along the way the player goes.
      here(api, 'blade_dash');
      _w.copy(_fwdW).multiplyScalar(DC).addScaledVector(_rightW, SIDE * DS);
      ctx.fx.dashStreaks(ctx.player.eye, _w);
      break;
    case CALL.shing:
      if (energy) here(api, 'lance_plasma', 0.6, 1.35);
      else here(api, 'katana_shing');
      break;
    case CALL.swing:
      api.katana.trail(true);
      break;
    case CALL.hit:
      // The one flash across him. No blood on him or under him: he does not bleed until the split. The line it leaves is
      // drawn on his back as the player stops behind him (gore draws only what faces the camera, and drips from it).
      api.crescent(SLICE, [-1, -0.4, 0.3], 2.2, 1.1, energy ? 'wave' : 'finisher');
      api.point('sternum', _w);
      api.bodyDir(CUT_DIR, _w2).normalize();
      if (energy) {
        ctx.fx.sparks(_w, _w2, 14, SPARK);
        ctx.audio.play('lance_plasma', { position: _w, pitch: 1.3, volume: 0.4 });
      } else {
        ctx.audio.play('flesh_slice', { position: _w, pitch: 1.25, volume: 0.6 });
        api.katana.blood(0.6);
      }
      break;
    case CALL.chop:
      // Heavy, deep impact chop on the hit frame as the blade slices through him; steel only.
      if (!energy) ctx.audio.play(CHOP_SOUND, { position: api.point('sternum', _w) });
      break;
    case CALL.stop:
      here(api, 'gear_rustle', 0.7);
      break;
    case CALL.backLine:
      // The cut's line on his back, which faces the player now: what the look comes back to.
      api.cutLine(SLICE);
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.lay:
      here(api, 'gear_rustle', 0.4);
      break;
    case CALL.rustle:
      here(api, 'gear_rustle', 0.6);
      break;
    case CALL.drip:
      // One drop off the point in the stillness.
      if (!energy) {
        api.katana.tip(_w);
        ctx.fx.bloodHit(_w, _down, 0.15);
        ctx.audio.play('blood_drip', { position: _w, volume: 0.5 });
      }
      break;
    case CALL.precut:
      // The split worked out ahead, while he stands locked (a slow kill frame otherwise).
      api.precut([SLICE]);
      break;
    case CALL.sheath:
      if (!energy) here(api, 'katana_sheath');
      break;
    case CALL.home:
      if (energy) here(api, 'katana_energy_off');
      else here(api, 'katana_click');
      break;
    case CALL.split:
      // He comes apart in two: the big split. Steel only: the energy blade's split stays silent, as before.
      if (!energy) ctx.audio.play(SPLIT_SOUND, { position: api.point('sternum', _w) });
      break;
    case CALL.part:
      if (!energy) ctx.audio.play('blood_spray_jet', { position: api.point('sternum', _w) });
      break;
  }
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  axesRead = false;
  stopped = false;
  laidFrom = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Fists up beside his head, elbows back and down (`flare` 0: never the scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;
/** Hands half raised in front of him, frozen in mid-flinch. */
const HANDS_HALF = { hands: 1, x: 0.12, y: 0.1, z: 0.14, flare: 0 } as const;
/** Locked: no more than a breath of a tremble, so he does not read as a frozen picture. */
export const LOCKED_TREMBLE = 0.9;

/** His locked pose, a chest a little high or a little low. */
const LOCK = { ...HANDS_HALF, head: -0.2, tremble: LOCKED_TREMBLE } as const;
/**
 * From the cut to the kill he is locked rigid, but never a frozen picture: short shallow breaths (his lean and head
 * between two settings every 0.15 to 0.2 s, about a centimetre at the chest), and one shiver at 0.95. His root never
 * moves (his hips stay on their spot), and the last key is 0.10 s and more before the kill (`ROOT_STILL`).
 */
export const BREATH: readonly VictimKey[] = [
  { t: HIT, shape: { ...LOCK, bend: -0.06 }, rate: 30, pull: -FLINCH, yaw: FACE },
  ...[0.5, 0.64, 0.79, 1.12, 1.27, 1.4].flatMap((t, i): VictimKey[] => [
    { t, shape: { ...LOCK, bend: -0.085, head: -0.23, drop: 0.012 }, rate: 7, pull: -FLINCH, yaw: FACE },
    { t: t + 0.07 + 0.02 * (i % 2), shape: { ...LOCK, bend: -0.055, drop: 0 }, rate: 7, pull: -FLINCH, yaw: FACE },
  ]),
  // One shiver.
  { t: 0.95, shape: { ...LOCK, bend: -0.07, tremble: 1.8 }, rate: 30, pull: -FLINCH, yaw: FACE },
  { t: 1.04, shape: { ...LOCK, bend: -0.06 }, rate: 30, pull: -FLINCH, yaw: FACE },
].sort((a, b) => a.t - b.t);

/** Palm and finger directions of a hand waiting under the screen; the hooks put both hands where they go. */
const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;
const OUT_L: V3 = [-0.24, -0.5, -0.3];
const OUT_R: V3 = [0.24, -0.5, -0.3];

/**
 * The hands' keys only say that they are drawn: `hooks.frame` puts the right hand on the hilt (`api.katana.pose`) and the
 * left on the sheath's mouth every frame from 0.18 to the end.
 */
const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: DRAW, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: DRAW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
];

/** The shake's cues, less its last (the energy blade's beam goes off at the click here, not in the shake). */
const shake = shakeCues(SHAKE_AT).filter(c => !('call' in c && c.call === SHAKE_CALL.off));

const cues: readonly Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.22, call: CALL.rustle },
  // The cut's sword whoosh peaks `SWING_LEAD` before `HIT` so the meteor chop does not bury it (katanaDisarm's pattern).
  ...swingCues(HIT - SWING_LEAD, 'katana_swing_light', { volume: SWING_VOLUME }),
  { t: THUMB, call: CALL.thumb },
  { t: +(HIT - SWING_LEAD - BRIGHT.peak).toFixed(3), sound: BRIGHT.id, volume: BRIGHT.volume },
  { t: DASH, call: CALL.dash },
  { t: DASH, fov: [5, 0.15] },
  { t: SHING, call: CALL.shing },
  { t: CLEAR, call: CALL.swing },
  // The flash and the line go on the frame before the blade reaches him (within one frame), while he is still in front.
  { t: FLASH, call: CALL.hit },
  { t: HIT, call: CALL.chop },
  { t: HIT, shake: 0.12 },
  { t: HIT + 0.012, call: CALL.trailOff },
  { t: ARRIVE, call: CALL.stop },
  { t: ARRIVE, kick: [0.012, -0.004] },
  { t: 0.75, call: CALL.drip },
  ...shake,
  { t: LIFT, call: CALL.lay },
  { t: BACK_LINE, call: CALL.backLine },
  { t: 1.24, call: CALL.precut },
  { t: POINT_IN, call: CALL.sheath },
  { t: HOME, call: CALL.home },
  { t: KILL, call: CALL.split },
  { t: PART, call: CALL.part },
] as Cue[]).sort((a, b) => a.t - b.t);

/**
 * Radians the look turns as the dash starts, toward the line (to the right: negative yaw), 0.8 of the line's angle, so it
 * looks nearly straight down the dash: he is on the left of the screen as the player closes and the blade rises through
 * him on the sheath side.
 */
export const DASH_YAW = -SIDE * DASH_ANGLE * 0.8;
/** The look has turned down the line, just before the cut (its turn is in the prediction of where he will be). */
export const TURNED_TO_LINE = 0.44;

/** Every key the look stops at holds (`smooth`): the bent knees, the stillness after the thumb, the beat, the arrival on him. */
const camera: readonly CamKey[] = [
  { t: 0.2, drop: 0, yaw: 0, pitch: 0, free: 0 },
  // The knees bend.
  { t: THUMB, drop: 0.1, yaw: 0, pitch: -0.03, free: 0, hold: true },
  { t: DASH, drop: 0.1, yaw: 0, pitch: -0.03, free: 0, hold: true },
  // Let go, and turned straight down the line as the player dashes.
  { t: 0.4, drop: 0.1, yaw: DASH_YAW * 0.3, pitch: -0.03, free: 1 },
  { t: TURNED_TO_LINE, drop: 0.1, yaw: DASH_YAW, pitch: -0.03, free: 1, hold: true },
  { t: ARRIVE, drop: 0.1, yaw: DASH_YAW, pitch: -0.03, free: 1, hold: true },
  { t: 0.62, drop: 0.04, yaw: DASH_YAW, pitch: 0, free: 1, hold: true },
  { t: LIFT, drop: 0.04, yaw: DASH_YAW, pitch: 0, free: 1, hold: true },
  // The look comes back over the left shoulder, the short way, and is on him by 1.40.
  { t: LOOKED, drop: 0, yaw: 0, pitch: 0, free: 0, hold: true },
];

const scene: ExecScene = {
  id: 'katanaDraw',
  bodies: ['stand'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  drawAt: DRAW,
  framing: { stand: { dist: STAND, aim: 'sternum', drop: 0 } },
  steps: STEPS,
  // The keyed tracks pass through their keys (scene.ts `smoothAt`); the hooks' own curves are smooth through theirs.
  smooth: true,
  camera,
  left,
  right,
  props: [
    { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    { t: SHOW, prop: 'sheath', hand: 'L', show: true, socket: 'mouth' },
    { t: LOWERED, prop: 'katana', hand: 'R', show: false },
    { t: LOWERED, prop: 'sheath', hand: 'L', show: false },
  ],
  victim: [
    // Afraid from the first frame: his fists come up beside his head.
    { t: 0.06, shape: { ...HANDS_UP, bend: -0.04, head: -0.1, tremble: 1.5 }, rate: 14 },
    // He sees it coming: half a step back, and turns to face the player's line.
    { t: 0.24, shape: { ...HANDS_UP, bend: -0.06, head: -0.12, tremble: 1.5 }, rate: 14 },
    { t: THUMB, shape: { ...HANDS_UP, bend: -0.06, head: -0.12, tremble: 2 }, rate: 14, pull: -FLINCH, yaw: FACE },
    { t: DASH, shape: { ...HANDS_UP, bend: -0.06, head: -0.2, tremble: 2 }, rate: 22, pull: -FLINCH, yaw: FACE },
    // The cut: he locks, hands frozen half raised. He does not fall, bleed or turn; he only breathes (`BREATH`).
    ...BREATH,
  ],
  cues,
  kill: { type: 'slash', region: 'chest', at: 'sternum', dir: CUT_DIR, force: 10, over: 100, slice: SLICE, part: 0.7, slide: 1.8 },
  // The cutting part in the middle of his chest at the hit, for `metrics().muzzleGap`.
  contact: { t: HIT, at: SLICE.at, off: SLICE.off, prop: 'katana', socket: 'mono' },
  // A draw has no swing back: its wind-up is the stillness after the thumb.
  cuts: [{ from: CLEAR, to: STOP, noWind: true }],
  // The blade turns about its length only between moves: with the sheath as it comes out, the shake's carry, onto the hand.
  turns: [{ from: THUMB_OUT, to: TURNED_BY }, shakeTurn(SHAKE_AT), { from: LIFT, to: LAID }],
  hooks: { begin, frame, cue, end },
};

export default scene;

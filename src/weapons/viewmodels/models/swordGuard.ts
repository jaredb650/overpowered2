/**
 * The katana's guard stance (right click held past the stab, `windup` in the rig) and anime-style bullet deflects
 * (`a.deflect` from `Rig.deflect`, with fallback for the legacy `a.parry` from `Rig.swing('block')`).
 *
 * Poses are the sword's position in view space (metres: +X right, +Y up, -Z ahead), then Euler XYZ radians,
 * matching swordClip.ts. Visual smears (deflect fans and glints) use SwordSmear strictly through its public API.
 */
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { inOut, outCubic } from '../curves';
import type { Anim } from '../def';
import type { Model } from '../kit/model';
import { SwordSmear, type SmearLook } from './swordSmear';

type Pose = readonly [number, number, number, number, number, number];

const DEG2RAD = Math.PI / 180;

/**
 * Centred guard stance: guard inside (50..58, 76..84), tip inside (36..44, 8..16), blade leaning ~22.7 deg left of
 * upright with flat toward the eye (showing the temper line) and edge away, passing ~4.5% left of the crosshair,
 * with both hands and forearms cleanly in view at the bottom middle.
 */
export const COCK: Pose = [0.109, -0.476, -1.21, 1.69, 0.406, -1.02];

/** Reference parry end pose (actual parry pose computes dynamically with an 8 cm forward hilt punch). */
export const PARRY: Pose = [-0.38, -0.32, -1.29, 0.39, 0.42, 0.72];

/** Raise timing: 0..100 ms into 3-degree overshoot, 100..140 ms settle into stance with glint; 160 ms release. */
const RAISE_OVER_S = 0.10;
const RAISE_TOTAL_S = 0.14;
const RELEASE_S = 0.16;
const OVERSHOOT_RAD = 3 * DEG2RAD;
const BREATH_PERIOD = 3.0;

/** Block timing: instant frame-0 snap, 60 ms hold + ring, 130 ms slow-fast-slow return (back at 190 ms). */
const BLOCK_HOLD_S = 0.06;
const BLOCK_TOTAL_S = 0.19;
/** Parry timing: instant frame-0 snap, 120 ms hold + ring, 160 ms return (back at 280 ms). */
const PARRY_HOLD_S = 0.12;
const PARRY_TOTAL_S = 0.28;
/** 40 Hz blade ring at 1 degree amplitude, dying away during hold. */
const RING_OMEGA = 40 * Math.PI * 2;
const RING_AMP = 1.0 * DEG2RAD;

/** Deterministic 8-entry slant table (degrees, up to 25 deg) so consecutive deflects never repeat. */
const SLANT_DEG: readonly number[] = [16, 6, 22, 10, 20, 8, 14, 24];
/** Subtle paired 3D pitch/depth offsets per slant index so cuts read as varied 3D slashes. */
const DEPTH_OFF: readonly number[] = [0.03, -0.03, 0.05, -0.05, 0.02, -0.05, 0.04, -0.02];

/** Deflect fan looks (exact spec colours and lifetimes). */
const BLOCK_FAN: SmearLook = { color: [1.8, 1.8, 1.7], life: 0.09, width: 0.96, bright: 1.0 };
const PARRY_FAN_TAIL: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 0.45 };
const PARRY_FAN_MID: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 0.85 };
const PARRY_FAN_EDGE: SmearLook = { color: [2.4, 2.2, 1.8], life: 0.14, width: 1.0, bright: 1.35 };

/** Steel & energy blade geometry constants matching sword.ts (for view-space fan/glint positions). */
const GUARD_Z = -0.112;
const BLADE_LEN = 0.86;
const sori = (s: number) => 0.03 * s * s;
const ROOT_LOCAL = new THREE.Vector3(0, sori(0.1), GUARD_Z - 0.008 - 0.1);
const TIP_LOCAL = new THREE.Vector3(0, sori(BLADE_LEN * 0.97), GUARD_Z - 0.008 - BLADE_LEN * 0.97);
const BLADE_REACH = TIP_LOCAL.length();

// Pre-allocated scratch math objects (zero hot-path allocations).
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hilt = new THREE.Vector3();
const _cutP = new THREE.Vector3();
const _tipTarget = new THREE.Vector3();
const _rootA = new THREE.Vector3();
const _tipA = new THREE.Vector3();
const _rootM = new THREE.Vector3();
const _tipM = new THREE.Vector3();
const _rootB = new THREE.Vector3();
const _tipB = new THREE.Vector3();
const _glintPt = new THREE.Vector3();
const _overshoot = new Float64Array(6);
const _tempPose = new Float64Array(6);
const _flushCam = new THREE.PerspectiveCamera();

/** Per-model SwordSmear instance for guard fans and glints (ribbon stays off via default STEEL_TRAIL). */
let smearModel: Model | null = null;
let guardSmear: SwordSmear | null = null;
let smearClock = { t: 0 };

/** Guard & deflect animation state (reset automatically on model swap or time rewind). */
let lastTime = -1;
let holding = false;
let lastRaiseP = 0;
let glintStage = 0;
let releaseT = RELEASE_S;
const releaseFrom = new Float64Array(6);
const renderedPose = new Float64Array(COCK);
let hasRendered = false;

let lastDeflectN = 0;
let lastParry = -1;
let deflectSeq = 0;
let deflectActive = false;
let deflectParry = false;
let deflectT = 0;
const deflectPose = new Float64Array(6);

function resetState(a: Anim): void {
  holding = false;
  lastRaiseP = 0;
  glintStage = 0;
  releaseT = RELEASE_S;
  hasRendered = false;
  lastDeflectN = a.deflect.n;
  lastParry = a.parry;
  deflectSeq = 0;
  deflectActive = false;
  deflectParry = false;
  deflectT = 0;
}

function syncModelAndClock(a: Anim): void {
  if (a.model !== smearModel || (lastTime >= 0 && a.time < lastTime - 1e-6)) {
    resetState(a);
    smearModel = a.model;
    guardSmear = null;
  }
  lastTime = a.time;
  smearClock.t = a.time;
}

function getSmear(a: Anim): SwordSmear | null {
  const model = a.model;
  if (!model) return null;
  if (!guardSmear) {
    smearClock = { t: a.time };
    const beamLen = BLADE_LEN - 0.03;
    const beamY = (s: number) => sori(s + 0.03);
    guardSmear = new SwordSmear([
      {
        obj: model.parts.beam!,
        root: new THREE.Vector3(0, beamY(0.12), -0.12),
        tip: new THREE.Vector3(0, beamY(beamLen * 0.97), -beamLen * 0.97),
      },
      {
        obj: model.parts.steel!,
        root: ROOT_LOCAL.clone(),
        tip: TIP_LOCAL.clone(),
      },
    ], smearClock);
  }
  if (!guardSmear.group.parent && model.root.parent) {
    model.root.parent.add(guardSmear.group);
  }
  smearClock.t = a.time;
  return guardSmear;
}

/**
 * Emits a glint with a slight birth-time lead so it already reads on frame 0 (SwordSmear's glint curve starts at 0
 * when age === 0 and ramps up over the first 20% of its life).
 */
function emitGlint(smear: SwordSmear, now: number, at: THREE.Vector3, size: number, ms: number, leadS = 0.012): void {
  smearClock.t = now - leadS;
  smear.glint(at, size, ms);
  smearClock.t = now;
}

/**
 * Pre-populates fan and glint vertex attributes before Three.js's `projectObject` uploads buffers for the current
 * frame. Without this, SwordSmear's `onBeforeRender` writes attributes after `objects.update` has already uploaded
 * the prior frame's buffers, delaying every new fan and expiration by one frame.
 */
function flushSmear(smear: SwordSmear | null): void {
  if (!smear) return;
  for (const name of ['bladeFans', 'bladeGlints'] as const) {
    const mesh = smear.group.getObjectByName(name) as THREE.Mesh | undefined;
    if (mesh) {
      mesh.onBeforeRender(
        null as unknown as THREE.WebGLRenderer,
        null as unknown as THREE.Scene,
        _flushCam,
        mesh.geometry,
        mesh.material as THREE.Material,
        null as unknown as THREE.Group,
      );
    }
  }
}

function mix(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
}

function composePoseMatrix(p: ArrayLike<number>): THREE.Matrix4 {
  _pos.set(p[0]!, p[1]!, p[2]!);
  _e.set(p[3]!, p[4]!, p[5]!, 'XYZ');
  _q.setFromEuler(_e);
  return _m.compose(_pos, _q, _one);
}

/** Transforms the steel blade's root and tip to view space for a given pose. */
function poseToBlade(p: ArrayLike<number>, outRoot: THREE.Vector3, outTip: THREE.Vector3): void {
  const m = composePoseMatrix(p);
  outRoot.copy(ROOT_LOCAL).applyMatrix4(m);
  outTip.copy(TIP_LOCAL).applyMatrix4(m);
}

/** View-space point at fraction `frac` (0 = guard, 1 = tip) along the blade for pose `p`. */
function bladePointAt(p: ArrayLike<number>, frac: number, out: THREE.Vector3): THREE.Vector3 {
  const s = clamp(frac) * BLADE_LEN;
  out.set(0, sori(s), GUARD_Z - 0.008 - s).applyMatrix4(composePoseMatrix(p));
  return out;
}

/**
 * Exact screen-space direction angle (radians, clockwise from straight up +Y) from view-space point `a` to `b`.
 * Because u = x/(-z) and v = y/(-z) have identical pixel scale on X and Y, atan2(du, dv) is the exact screen angle.
 */
function screenAngle(a: THREE.Vector3, b: THREE.Vector3): number {
  const za = Math.max(0.05, -a.z);
  const zb = Math.max(0.05, -b.z);
  return Math.atan2(b.x / zb - a.x / za, b.y / zb - a.y / za);
}

/**
 * Solves a 6-DOF sword pose whose hilt sits at `hilt` and whose blade points along exact screen angle `ang`
 * (clockwise from +Y), with its tip at view depth `tipZ` and axial roll `rz`.
 */
function solveBladePose(
  out: Float64Array,
  hilt: THREE.Vector3,
  ang: number,
  tipZ: number,
  rz: number,
): void {
  const zh = Math.max(0.1, -hilt.z);
  const uH = hilt.x / zh;
  const vH = hilt.y / zh;
  const s = Math.max(0.15, -tipZ);
  const sinA = Math.sin(ang);
  const cosA = Math.cos(ang);
  const d0x = uH * s - hilt.x;
  const d0y = vH * s - hilt.y;
  const d0z = tipZ - hilt.z;
  const qa = s * s;
  const qb = 2 * s * (d0x * sinA + d0y * cosA);
  const qc = d0x * d0x + d0y * d0y + d0z * d0z - BLADE_REACH * BLADE_REACH;
  const disc = Math.max(0, qb * qb - 4 * qa * qc);
  const R = (-qb + Math.sqrt(disc)) / (2 * qa);
  _tipTarget.set(s * (uH + R * sinA), s * (vH + R * cosA), tipZ);
  _dir.subVectors(_tipTarget, hilt).normalize();
  const ry = Math.asin(clamp(-_dir.x, -0.995, 0.995));
  const rx = Math.atan2(_dir.y, -_dir.z);
  out[0] = hilt.x;
  out[1] = hilt.y;
  out[2] = hilt.z;
  out[3] = rx;
  out[4] = ry;
  out[5] = rz;
}

/**
 * The `windup` move: raises in 140 ms (0..100 ms to a 3-degree overshoot, 100..140 ms settle with a glint running
 * from mid-blade to tip), holds with a 0.5 cm / 3 s breath, and returns to `rest` in 160 ms on release.
 */
export function guardClip(a: Anim, cur: Float64Array, from: Float64Array, rest: Pose): void {
  syncModelAndClock(a);
  if (a.charge > 0) {
    if (!holding || a.swingP < lastRaiseP - 1e-6) {
      holding = true;
      glintStage = 0;
    }
    lastRaiseP = a.swingP;
    const tRaise = a.swingP * a.swingSeconds;

    // 3-degree overshoot past COCK in the left-lean direction.
    _overshoot[0] = COCK[0] - 0.008;
    _overshoot[1] = COCK[1] + 0.005;
    _overshoot[2] = COCK[2] - 0.006;
    _overshoot[3] = COCK[3] + 0.022;
    _overshoot[4] = COCK[4] + OVERSHOOT_RAD;
    _overshoot[5] = COCK[5] - 0.025;

    if (tRaise <= RAISE_OVER_S) {
      mix(cur, from, _overshoot, outCubic(clamp(tRaise / RAISE_OVER_S)));
    } else if (tRaise < RAISE_TOTAL_S) {
      const k = inOut(clamp((tRaise - RAISE_OVER_S) / (RAISE_TOTAL_S - RAISE_OVER_S)));
      mix(cur, _overshoot, COCK, k);
      // Crisp traveling glint running from the middle of the blade to the tip as it settles.
      const smear = getSmear(a);
      if (smear) {
        if (glintStage < 1) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.50, _glintPt), 0.11, 48, 0.008);
          glintStage = 1;
        }
        if (glintStage < 2 && tRaise >= 0.116) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.73, _glintPt), 0.12, 48, 0.008);
          glintStage = 2;
        }
        if (glintStage < 3 && tRaise >= 0.132) {
          emitGlint(smear, a.time, bladePointAt(cur, 0.95, _glintPt), 0.13, 55, 0.008);
          glintStage = 3;
        }
      }
    } else {
      // Held stance with slow 3 s breath (~0.5 cm tip drift).
      for (let i = 0; i < 6; i++) cur[i] = COCK[i]!;
      if (glintStage < 3 && tRaise < 0.18) {
        const smear = getSmear(a);
        if (smear) emitGlint(smear, a.time, bladePointAt(cur, 0.95, _glintPt), 0.13, 55, 0.008);
        glintStage = 3;
      }
      const phase = ((tRaise - RAISE_TOTAL_S) / BREATH_PERIOD) * Math.PI * 2;
      const breath = Math.sin(phase);
      cur[1] = cur[1]! + breath * 0.0018;
      cur[3] = cur[3]! + breath * 0.0028;
      cur[4] = cur[4]! + Math.cos(phase) * 0.0012;
    }
  } else {
    if (holding) {
      holding = false;
      releaseT = 0;
      releaseFrom.set(hasRendered ? renderedPose : cur);
      deflectActive = false;
    }
    releaseT += a.dt;
    mix(cur, releaseFrom, rest, inOut(clamp(releaseT / RELEASE_S)));
  }
}

/** Triggers a one-frame anime snap deflect (block or parry) and emits its fan (and parry glint). */
function triggerDeflect(a: Anim, px: number, py: number, pz: number, parry: boolean): void {
  const smear = getSmear(a);
  deflectSeq++;
  deflectActive = true;
  deflectParry = parry;
  deflectT = 0;

  _cutP.set(px, py, Math.min(-0.25, pz));

  // Previous frame's blade root and tip in view space.
  let havePrev = smear ? smear.where(_rootA, _tipA) : false;
  if (!havePrev) {
    poseToBlade(hasRendered ? renderedPose : COCK, _rootA, _tipA);
    havePrev = true;
  }
  const prevAng = screenAngle(_rootA, _tipA);

  if (parry) {
    // Parry: hilt punches 8 cm forward and shifts down-left so the blade sweeps 150 deg across P and points cleanly
    // into the crosshair (50, 50) with full readable blade length and both hands natural below 68%.
    _hilt.set(-0.38, -0.32, COCK[2] - 0.08);
    _tipTarget.set(0, 0, _hilt.z - 0.77);
    _dir.subVectors(_tipTarget, _hilt).normalize();
    deflectPose[0] = _hilt.x;
    deflectPose[1] = _hilt.y;
    deflectPose[2] = _hilt.z;
    deflectPose[3] = Math.atan2(_dir.y, -_dir.z);
    deflectPose[4] = Math.asin(clamp(-_dir.x, -0.995, 0.995));
    deflectPose[5] = 0.72;

    poseToBlade(deflectPose, _rootB, _tipB);
    const endAng = screenAngle(_rootB, _tipB);

    if (smear) {
      // Smooth 150-degree golden-white arc across P and the crosshair using 3 overlapping 58-deg fan segments
      // with rising brightness so the additive overlap eliminates mid-arc seams (uses 3 of 4 fan pool slots).
      const startAng = endAng - 150 * DEG2RAD;
      const fanZ = _hilt.z - 0.26;
      const emitArc = (a0: number, z0: number, rz0: number, a1: number, z1: number, rz1: number, look: SmearLook) => {
        solveBladePose(_tempPose, _hilt, a0, z0, rz0);
        poseToBlade(_tempPose, _rootA, _tipA);
        solveBladePose(_tempPose, _hilt, a1, z1, rz1);
        poseToBlade(_tempPose, _rootM, _tipM);
        smear.fan(_rootA, _tipA, _rootM, _tipM, look);
      };
      emitArc(startAng, fanZ, -0.95, startAng + 58 * DEG2RAD, fanZ - 0.08, -0.45, PARRY_FAN_TAIL);
      emitArc(startAng + 46 * DEG2RAD, fanZ - 0.06, -0.55, startAng + 104 * DEG2RAD, fanZ - 0.22, 0.15, PARRY_FAN_MID);
      solveBladePose(_tempPose, _hilt, startAng + 92 * DEG2RAD, fanZ - 0.18, 0.0);
      poseToBlade(_tempPose, _rootM, _tipM);
      smear.fan(_rootM, _tipM, _rootB, _tipB, PARRY_FAN_EDGE);
      // Large bright star glint right at the cut point P, visible from frame 0.
      emitGlint(smear, a.time, _cutP, 0.30, 135, 0.016);
    }
    return;
  }

  // Plain block: odd deflects end right of P (+1), even deflects end left of P (-1).
  const side = deflectSeq % 2 === 1 ? 1 : -1;
  const idx = (deflectSeq - 1) % SLANT_DEG.length;
  const slantRad = SLANT_DEG[idx]! * DEG2RAD;
  const depthOff = DEPTH_OFF[idx]!;

  // Shift hilt up to 6 cm from stance toward P.
  _hilt.set(COCK[0], COCK[1], COCK[2]);
  _dir.subVectors(_cutP, _hilt);
  const dist = _dir.length();
  if (dist > 0.06) _dir.multiplyScalar(0.06 / dist);
  _hilt.add(_dir);

  const angA = screenAngle(_hilt, _cutP);

  // Target screen angle: A turned 45 deg + deterministic slant to the chosen side, guaranteeing >= 80 deg snap
  // while keeping both hands cleanly visible and every cut reading as a sharp diagonal anime slash.
  let endAng = angA + side * (45 * DEG2RAD + slantRad);
  const minSnap = (82 + SLANT_DEG[idx]! * 0.35) * DEG2RAD;
  if (side * (endAng - prevAng) < minSnap) {
    endAng = prevAng + side * minSnap;
  }
  endAng = clamp(endAng, -76 * DEG2RAD, 76 * DEG2RAD);
  // Keep at least 42 deg past A on the chosen side.
  if (side * (endAng - angA) < 42 * DEG2RAD) {
    endAng = clamp(angA + side * 45 * DEG2RAD, -76 * DEG2RAD, 76 * DEG2RAD);
  }

  // Edge leads the cut: positive roll for left-to-right cuts, negative roll for right-to-left cuts.
  const rz = side > 0 ? 0.55 + depthOff : -0.85 + depthOff;
  const tipZ = _hilt.z - 0.16 + depthOff * 0.35;
  solveBladePose(deflectPose, _hilt, endAng, tipZ, rz);
  poseToBlade(deflectPose, _rootB, _tipB);

  if (smear) {
    // If previous blade was not already on the other side of P, start the fan 45 deg the other way so it crosses P.
    const onOtherSide = -side * (prevAng - angA) >= 20 * DEG2RAD;
    if (!onOtherSide) {
      const startAng = clamp(angA - side * 45 * DEG2RAD, -88 * DEG2RAD, 88 * DEG2RAD);
      solveBladePose(_tempPose, _hilt, startAng, tipZ, -rz * 0.6);
      poseToBlade(_tempPose, _rootA, _tipA);
    }
    smear.fan(_rootA, _tipA, _rootB, _tipB, BLOCK_FAN);
  }
}

/**
 * Deflect overlay: runs after the move clip each frame. Detects new `a.deflect` hits (and legacy `a.parry` block calls),
 * snaps instantly on frame 0 with no in-between frames, holds with a 40 Hz ring, and returns smoothly to the stance.
 */
export function blockOverlay(a: Anim, cur: Float64Array): void {
  syncModelAndClock(a);

  const d = a.deflect;
  const newDeflect = d.n !== lastDeflectN;
  const legacyBlock = !newDeflect && a.parry >= 0 && (lastParry < 0 || a.parry < lastParry - 1e-6);

  if (newDeflect) {
    lastDeflectN = d.n;
    lastParry = a.parry;
    triggerDeflect(a, d.x, d.y, d.z, d.parry);
  } else if (legacyBlock) {
    lastParry = a.parry;
    // Legacy block call before K2 lands: cut point straight ahead, 0.6 m out and slightly below crosshair.
    triggerDeflect(a, 0, -0.05, -0.6, false);
  } else {
    lastParry = a.parry;
    if (deflectActive) deflectT += a.dt;
  }

  // A left-click swing or other move cancels any lingering deflect return.
  if (a.swing !== 'windup' && !newDeflect && !legacyBlock) {
    deflectActive = false;
  }

  if (deflectActive) {
    const holdS = deflectParry ? PARRY_HOLD_S : BLOCK_HOLD_S;
    const totalS = deflectParry ? PARRY_TOTAL_S : BLOCK_TOTAL_S;

    if (deflectT <= holdS) {
      for (let i = 0; i < 6; i++) cur[i] = deflectPose[i]!;
      const decay = 1 - clamp(deflectT / holdS);
      const ring = Math.sin(deflectT * RING_OMEGA) * RING_AMP * decay;
      cur[3] = cur[3]! + ring;
      cur[4] = cur[4]! + ring * 0.7;
    } else if (deflectT < totalS) {
      const k = inOut(clamp((deflectT - holdS) / (totalS - holdS)));
      mix(cur, deflectPose, cur, k);
    } else {
      deflectActive = false;
    }
  }

  // Flush fans & glints before Three.js uploads buffers in projectObject so frame-0 hits and expirations are exact.
  flushSmear(guardSmear);

  renderedPose.set(cur);
  hasRendered = true;
}

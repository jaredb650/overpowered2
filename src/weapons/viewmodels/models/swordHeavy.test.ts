/**
 * Measured verification of the new katana combat animations (docs/proposals/katana-combat-neon-guide.md, Section 5.2):
 * 3-hit light stab chain (`stab1..3`), 5 directional heavy loads + strikes (`load`, `heavyUp`, `heavyOverhead`,
 * `heavyLeft`, `heavyRight`, `heavyThrust`), quick-tap parry from rest + chained parry, and `parryWhiff`.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SwordLoad, SwordMove } from '../../../core/gameplay';
import { Arm } from '../arms';
import { Anim } from '../def';
import { inView, sleeveEnd } from '../execution';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { bladeShoulder, SHOULDER_L, SHOULDER_R } from '../rig';
import { KATANA, swordDef } from './sword';
import {
  CHARGED_THRUSTS, clip, clipPose, clipTime, HEAVY_CHARGED_THRESHOLD, KATANA_BEATS, KATANA_CHARGED_BEATS,
  KATANA_CHARGED_CUTS, KATANA_CHARGED_POSES, KATANA_CUTS, KATANA_POSES, LOAD, REST, resetClip, THRUSTS,
} from './swordClip';
import { cutPose, type Cut } from './swordCut';
import { CHECK, getActiveGuardId, isGuardHolding, PARRY } from './swordGuard';

const W = 1440;
const H = 900;
const DIAG = Math.hypot(W, H);
const TAN = Math.tan((29 * Math.PI) / 180);
const DEG = 180 / Math.PI;
const HZ = 60;
const DT = 1 / HZ;

const HEAVY_CUTS = {
  heavyUp: { len: 0.52, impact: 135 / 520, dir: 'up' as SwordLoad },
  heavyOverhead: { len: 0.60, impact: 160 / 600, dir: 'overhead' as SwordLoad },
  heavyLeft: { len: 0.56, impact: 150 / 560, dir: 'left' as SwordLoad },
  heavyRight: { len: 0.56, impact: 150 / 560, dir: 'right' as SwordLoad },
} as const;
type HeavyCut = keyof typeof HEAVY_CUTS;

const THRUST_MOVES = {
  stab1: { len: 0.22, impact: 60 / 220, loadDir: null as SwordLoad | null },
  stab2: { len: 0.24, impact: 64 / 240, loadDir: null as SwordLoad | null },
  stab3: { len: 0.30, impact: 84 / 300, loadDir: null as SwordLoad | null },
  heavyThrust: { len: 0.62, impact: 150 / 620, loadDir: 'thrust' as SwordLoad | null },
} as const;
type ThrustMove = keyof typeof THRUST_MOVES;

interface Frame {
  t: number;
  p: number;
  ct: number;
  h: THREE.Vector3;
  q: THREE.Quaternion;
  b: THREE.Vector3;
  e: THREE.Vector3;
  raw: number[];
}

function screen(v: THREE.Vector3): THREE.Vector2 {
  return new THREE.Vector2(
    (0.5 + (0.5 * (v.x / -v.z)) / (TAN * (W / H))) * W,
    (0.5 - (0.5 * (v.y / -v.z)) / TAN) * H,
  );
}

function guardPt(f: Frame): THREE.Vector3 {
  return f.h.clone().addScaledVector(f.b, 0.112);
}

function tipPt(f: Frame): THREE.Vector3 {
  return f.h.clone().addScaledVector(f.b, 0.98);
}

function midPt(f: Frame): THREE.Vector3 {
  return f.h.clone().addScaledVector(f.b, 0.54);
}

function poseToFrame(pose: ArrayLike<number>, t: number, p: number, ct = p): Frame {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose[3]!, pose[4]!, pose[5]!, 'XYZ'));
  return {
    t,
    p,
    ct,
    h: new THREE.Vector3(pose[0]!, pose[1]!, pose[2]!),
    q,
    b: new THREE.Vector3(0, 0, -1).applyQuaternion(q),
    e: new THREE.Vector3(0, -1, 0).applyQuaternion(q),
    raw: [pose[0]!, pose[1]!, pose[2]!, pose[3]!, pose[4]!, pose[5]!],
  };
}

function stepClip(a: Anim, t: number): Frame {
  a.time = t;
  a.gunP.set(0, 0, 0);
  a.gunR.set(0, 0, 0);
  clip(a);
  return poseToFrame(clipPose(), t, a.swingP, clipTime.t);
}

function crosshairDistPx(f: Frame): number {
  const g = screen(guardPt(f));
  const t = screen(tipPt(f));
  const d = t.clone().sub(g);
  const c = new THREE.Vector2(W / 2, H / 2);
  const u = THREE.MathUtils.clamp(c.clone().sub(g).dot(d) / Math.max(1e-6, d.lengthSq()), 0, 1);
  return g.clone().addScaledVector(d, u).distanceTo(c);
}

function rollStepDeg(a: Frame, b: Frame): number {
  const rel = b.q.clone().multiply(a.q.clone().invert());
  if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  const bm = a.b.clone().add(b.b).normalize();
  return 2 * Math.atan2(new THREE.Vector3(rel.x, rel.y, rel.z).dot(bm), rel.w) * DEG;
}

function playHeavyFromLoad(
  move: HeavyCut,
  holdSec = 1.2,
  hz = HZ,
  heavyCharge = 0,
): { loadFrames: Frame[]; strikeFrames: Frame[] } {
  resetClip();
  const a = new Anim();
  a.dt = 1 / hz;
  let t = 0;
  const spec = HEAVY_CUTS[move];
  a.swing = 'load';
  a.load = spec.dir;
  a.swingSeconds = 1;
  a.swingP = 0;
  const loadFrames: Frame[] = [];
  const loadSteps = Math.round(holdSec * hz);
  for (let i = 1; i <= loadSteps; i++) {
    t += a.dt;
    a.swingP = i / hz;
    loadFrames.push(stepClip(a, t));
  }
  a.swing = move;
  a.load = null;
  a.swingSeconds = spec.len;
  a.impact = spec.impact;
  a.heavyCharge = heavyCharge;
  a.contact = -1;
  const strikeFrames: Frame[] = [];
  const strikeSteps = Math.ceil(spec.len * hz);
  for (let i = 1; i <= strikeSteps; i++) {
    t += a.dt;
    a.swingP = (i / hz) / spec.len;
    strikeFrames.push(stepClip(a, t));
  }
  return { loadFrames, strikeFrames };
}

function playThrust(
  move: ThrustMove,
  hz = HZ,
  fromLoadSec = 0,
  heavyCharge = 0,
): { loadFrames: Frame[]; strikeFrames: Frame[] } {
  resetClip();
  const a = new Anim();
  a.dt = 1 / hz;
  let t = 0;
  const spec = THRUST_MOVES[move];
  const loadFrames: Frame[] = [];
  if (fromLoadSec > 0 && spec.loadDir) {
    a.swing = 'load';
    a.load = spec.loadDir;
    a.swingSeconds = 1;
    a.swingP = 0;
    const loadSteps = Math.round(fromLoadSec * hz);
    for (let i = 1; i <= loadSteps; i++) {
      t += a.dt;
      a.swingP = i / hz;
      loadFrames.push(stepClip(a, t));
    }
  }
  a.swing = move;
  a.load = null;
  a.swingSeconds = spec.len;
  a.impact = spec.impact;
  a.heavyCharge = heavyCharge;
  a.contact = -1;
  a.sink = 0;
  const strikeFrames: Frame[] = [];
  const strikeSteps = Math.ceil(spec.len * hz);
  for (let i = 1; i <= strikeSteps; i++) {
    t += a.dt;
    a.swingP = (i / hz) / spec.len;
    strikeFrames.push(stepClip(a, t));
  }
  return { loadFrames, strikeFrames };
}

/** Build a real swordDef + ArmR/ArmL pair for palm-to-grip socket verification (no browser needed). */
function makeRealSwordArms(): {
  def: ReturnType<typeof swordDef>;
  armR: Arm;
  armL: Arm;
  root: THREE.Group;
  gun: THREE.Group;
  checkPalmErrCm: (pose: ArrayLike<number>) => { errR: number; errL: number };
  checkSleeveEnds: (pose: ArrayLike<number>) => { inViewR: boolean; inViewL: boolean };
} {
  const g = globalThis as { document?: unknown };
  if (g.document === undefined) {
    g.document = {
      createElement: () => ({
        width: 64,
        height: 64,
        getContext: () => ({
          createRadialGradient: () => ({ addColorStop() {} }),
          createLinearGradient: () => ({ addColorStop() {} }),
          fillRect() {},
          clearRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          fill() {},
          arc() {},
          fillText() {},
          save() {},
          restore() {},
        }),
      }),
    };
  }
  const mat = new THREE.MeshStandardMaterial();
  const kit = new Kit({
    hard: mat,
    glass: mat,
    decal: mat,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const m = new THREE.MeshBasicMaterial({ color });
      m.color.multiplyScalar(intensity);
      m.userData.base = m.color.clone();
      return m;
    },
  } as unknown as VmMaterials);
  const def = swordDef(kit);
  const root = new THREE.Group();
  const gun = new THREE.Group();
  gun.add(def.model.root);
  const armR = new Arm(kit, 1);
  const armL = new Arm(kit, -1);
  root.add(gun, armR.mesh, armL.mesh);
  const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
  const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);
  const pR = new THREE.Vector3();
  const pL = new THREE.Vector3();
  const qR = new THREE.Quaternion();
  const qL = new THREE.Quaternion();
  const palmPos = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const endR = new THREE.Vector3();
  const endL = new THREE.Vector3();

  const checkPalmErrCm = (pose: ArrayLike<number>) => {
    gun.position.set(pose[0]!, pose[1]!, pose[2]!);
    gun.rotation.set(pose[3]!, pose[4]!, pose[5]!, 'XYZ');
    root.updateMatrixWorld(true);
    def.model.sockets.gripR!.getWorldPosition(pR);
    def.model.sockets.gripR!.getWorldQuaternion(qR);
    def.model.sockets.gripL!.getWorldPosition(pL);
    def.model.sockets.gripL!.getWorldQuaternion(qL);
    armR.solve(pR, qR, bladeShoulder(SHOULDER_R, gun.position.y, shoulder), POLE_R, 1);
    armL.solve(pL, qL, bladeShoulder(SHOULDER_L, gun.position.y, shoulder), POLE_L, 1);
    armR.bones[3]!.updateMatrixWorld(true);
    armL.bones[3]!.updateMatrixWorld(true);
    armR.bones[3]!.getWorldPosition(palmPos);
    const errR = palmPos.distanceTo(pR) * 100;
    armL.bones[3]!.getWorldPosition(palmPos);
    const errL = palmPos.distanceTo(pL) * 100;
    return { errR, errL };
  };

  const checkSleeveEnds = (pose: ArrayLike<number>) => {
    gun.position.set(pose[0]!, pose[1]!, pose[2]!);
    gun.rotation.set(pose[3]!, pose[4]!, pose[5]!, 'XYZ');
    root.updateMatrixWorld(true);
    def.model.sockets.gripR!.getWorldPosition(pR);
    def.model.sockets.gripL!.getWorldPosition(pL);
    sleeveEnd(pR, bladeShoulder(SHOULDER_R, gun.position.y, shoulder), endR);
    sleeveEnd(pL, bladeShoulder(SHOULDER_L, gun.position.y, shoulder), endL);
    return {
      inViewR: inView(endR, TAN, W / H),
      inViewL: inView(endL, TAN, W / H),
    };
  };
  return { def, armR, armL, root, gun, checkPalmErrCm, checkSleeveEnds };
}

function bladeInView(f: Frame, includeHilt = false): boolean {
  const a = includeHilt ? f.h.clone().addScaledVector(f.b, -KATANA.pommelEnd) : guardPt(f);
  const t = tipPt(f);
  const p = new THREE.Vector3();
  for (let i = 0; i <= 20; i++) {
    p.lerpVectors(a, t, i / 20);
    if (inView(p, TAN, W / H)) return true;
  }
  return false;
}

beforeEach(() => resetClip());

describe('four directional heavy cuts (Section 5.2)', () => {
  it('meets guard diagonal/height share, hand path, and tip/guard travel ratio on all four cuts', () => {
    const out = new Float64Array(6);
    const sampleArc = (cut: Cut, n: number, fromA: number, toA: number): Frame[] => {
      const fr: Frame[] = [];
      for (let i = 0; i <= n; i++) {
        const ang = fromA + (toA - fromA) * (i / n);
        cutPose(out, cut, ang);
        fr.push(poseToFrame(out, i / n, i / n));
      }
      return fr;
    };

    for (const move of ['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const) {
      const cut = KATANA_CUTS[move];
      const all = sampleArc(cut, 120, cut.from, cut.to);
      const strike = sampleArc(cut, 80, cut.from, 0);

      // Guard travel on screen, wind-up to END, share of diagonal (1698 px) or height (900 px).
      const gStart = screen(guardPt(all[0]!));
      const gEnd = screen(guardPt(all[all.length - 1]!));
      const guardDiagPct = (gStart.distanceTo(gEnd) / DIAG) * 100;
      if (move === 'heavyLeft' || move === 'heavyRight') expect(guardDiagPct).toBeGreaterThanOrEqual(85);
      if (move === 'heavyUp') {
        expect(guardDiagPct).toBeGreaterThanOrEqual(45);
        const guardRisePct = ((gStart.y - gEnd.y) / H) * 100;
        expect(guardRisePct).toBeGreaterThanOrEqual(80);
      }
      if (move === 'heavyOverhead') {
        const guardDropPct = ((gEnd.y - gStart.y) / H) * 100;
        expect(guardDropPct).toBeGreaterThanOrEqual(95);
      }

      // Hand path, COIL to END, metres.
      let handArc = 0;
      for (let i = 1; i < all.length; i++) handArc += all[i]!.h.distanceTo(all[i - 1]!.h);
      const handStraight = all[0]!.h.distanceTo(all[all.length - 1]!.h);
      if (move === 'heavyLeft' || move === 'heavyRight') expect(handArc).toBeGreaterThanOrEqual(0.95);
      else if (move === 'heavyUp') expect(handArc).toBeGreaterThanOrEqual(0.50);
      else expect(handStraight).toBeGreaterThanOrEqual(0.45);

      // Tip path over guard path, COIL to CONTACT.
      let tipPath = 0;
      let guardPath = 0;
      for (let i = 1; i < strike.length; i++) {
        tipPath += tipPt(strike[i]!).distanceTo(tipPt(strike[i - 1]!));
        guardPath += guardPt(strike[i]!).distanceTo(guardPt(strike[i - 1]!));
      }
      const ratio = tipPath / guardPath;
      expect(ratio).toBeLessThanOrEqual(move === 'heavyOverhead' ? 3.2 : 1.6);
    }
  });

  it('keeps heavyOverhead wrist share under 50%, arm turn >= 40 deg, and dead centred (abs(x) <= 0.001 m)', () => {
    const cut = KATANA_CUTS.heavyOverhead;
    const N = 120;
    let armTurn = 0;
    let wristTurn = 0;
    let bladeTurn = 0;

    // In cutThrough, lever angle `angle` IS the arm angle in the plane; `wrist` is the blade's angle relative to the lever.
    // Measure directly from 3D shoulder->hilt and blade vectors in the cutting plane, matching katanaBehead.chopShares.
    const pivot = new THREE.Vector3(...cut.pivot);
    const n = new THREE.Vector3(...cut.n);
    const planeFwd = new THREE.Vector3(...cut.d);
    const planeUp = new THREE.Vector3(...cut.e);
    const out = new Float64Array(6);

    const sample = (ang: number) => {
      cutPose(out, cut, ang);
      const f = poseToFrame(out, 0, 0);
      const armV = f.h.clone().sub(pivot).normalize();
      const phi = Math.atan2(armV.dot(planeUp), armV.dot(planeFwd));
      const theta = Math.atan2(f.b.dot(planeUp), f.b.dot(planeFwd));
      let w = theta - phi;
      while (w > Math.PI) w -= Math.PI * 2;
      while (w < -Math.PI) w += Math.PI * 2;
      return { phi, theta, w, bladeDotN: Math.abs(f.b.dot(n)) };
    };

    let prev = sample(cut.from);
    for (let i = 1; i <= N; i++) {
      const ang = cut.from + (cut.to - cut.from) * (i / N);
      const cur = sample(ang);
      const dPhi = Math.atan2(Math.sin(cur.phi - prev.phi), Math.cos(cur.phi - prev.phi));
      const dW = Math.atan2(Math.sin(cur.w - prev.w), Math.cos(cur.w - prev.w));
      armTurn += Math.abs(dPhi);
      wristTurn += Math.abs(dW);
      bladeTurn += Math.abs(dPhi + dW);
      prev = cur;
    }
    const wristSharePct = (wristTurn / bladeTurn) * 100;
    expect(wristSharePct).toBeLessThan(50);
    expect(armTurn * DEG).toBeGreaterThanOrEqual(40);

    // Centred (v2): largest abs(x) of hilt, guard, and tip on every frame of the load (post-entry) and move up to `set`.
    const { loadFrames, strikeFrames } = playHeavyFromLoad('heavyOverhead', 1.2, 60);
    const B = KATANA_BEATS.heavyOverhead;
    let maxAbsX = 0;
    for (const f of loadFrames) {
      if (f.p >= 0.16) maxAbsX = Math.max(maxAbsX, Math.abs(f.h.x), Math.abs(guardPt(f).x), Math.abs(tipPt(f).x));
    }
    for (const f of strikeFrames) {
      if (f.p <= B.set) maxAbsX = Math.max(maxAbsX, Math.abs(f.h.x), Math.abs(guardPt(f).x), Math.abs(tipPt(f).x));
    }
    expect(maxAbsX).toBeLessThanOrEqual(0.001);
  });

  it('load("overhead") keeps hilt, pommel, and blade cleanly above the crosshair, and heavyOverhead plunges steeply downward at stop', () => {
    const { loadFrames, strikeFrames } = playHeavyFromLoad('heavyOverhead', 1.2, 60);
    const B = KATANA_BEATS.heavyOverhead;

    // The lower hand and forearm must clear the target even before the charge reaches full strength.
    const { armL, armR, checkPalmErrCm } = makeRealSwordArms();
    const postEntry = loadFrames.filter(f => f.p >= 0.16);
    expect(postEntry.length).toBeGreaterThan(20);
    for (const f of postEntry) {
      for (const v of f.raw) expect(Number.isFinite(v)).toBe(true);
      const hiltYPct = (screen(f.h).y / H) * 100;
      const pommel = f.h.clone().addScaledVector(f.b, -KATANA.pommelEnd);
      const pommelYPct = (screen(pommel).y / H) * 100;
      const bladePitchDeg = Math.atan2(f.b.y, -f.b.z) * DEG;
      expect(hiltYPct).toBeLessThan(0);
      expect(pommelYPct).toBeLessThan(20);
      expect(bladePitchDeg).toBeGreaterThan(110);
      checkPalmErrCm(f.raw);
      for (const arm of [armL, armR]) {
        for (const bone of [1, 3]) { // elbow and palm
          expect(screen(arm.bones[bone]!.position).y).toBeLessThan(0.2 * H);
        }
      }
    }

    // At stop/end, the chop drives steeply downward (blade pitch <= -32 deg, tip projected far below screen center).
    const endFrame = poseToFrame(KATANA_POSES.heavyOverhead.end, 0, B.stop);
    const endBladePitchDeg = Math.atan2(endFrame.b.y, -endFrame.b.z) * DEG;
    const endTipYPct = (screen(tipPt(endFrame)).y / H) * 100;
    const endHiltYPct = (screen(endFrame.h).y / H) * 100;
    expect(endBladePitchDeg).toBeLessThanOrEqual(-32);
    expect(endTipYPct).toBeGreaterThanOrEqual(100);
    expect(endHiltYPct).toBeGreaterThanOrEqual(88);

    // Every strike frame is finite (no NaNs/flips).
    for (const f of strikeFrames) {
      for (const v of f.raw) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it.each(['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const)(
    '%s: zero flat leading, zero roll, in cutting plane, accurate contact crosshair, fastest at blow, dead-still hold',
    move => {
      const { strikeFrames } = playHeavyFromLoad(move, 1.2, 240);
      const B = KATANA_BEATS[move];
      const cut = KATANA_CUTS[move];
      const n = new THREE.Vector3(...cut.n);

      const loadIdx = strikeFrames.findIndex(f => f.p >= B.load);
      const hitIdx = strikeFrames.findIndex(f => f.p >= B.hit);
      const stopIdx = strikeFrames.findIndex(f => f.p >= B.stop);
      expect(loadIdx).toBeGreaterThan(0);
      expect(hitIdx).toBeGreaterThan(loadIdx);
      expect(stopIdx).toBeGreaterThan(hitIdx);

      let maxFlat = 0;
      let maxPlane = 0;
      let rollSum = 0;
      for (let i = loadIdx; i < stopIdx; i++) {
        const f = strikeFrames[i]!;
        const g = strikeFrames[i + 1]!;
        const v = midPt(g).sub(midPt(f));
        if (v.length() > 1e-4) {
          const flatN = new THREE.Vector3().crossVectors(f.b, f.e).normalize();
          maxFlat = Math.max(maxFlat, Math.abs(Math.asin(THREE.MathUtils.clamp(v.clone().normalize().dot(flatN), -1, 1))) * DEG);
        }
        maxPlane = Math.max(maxPlane, Math.abs(Math.asin(THREE.MathUtils.clamp(f.b.dot(n), -1, 1))) * DEG);
        rollSum += rollStepDeg(f, g);
      }
      expect(maxFlat).toBeLessThanOrEqual(3);
      expect(maxPlane).toBeLessThanOrEqual(1);
      expect(Math.abs(rollSum)).toBeLessThanOrEqual(2);

      // Crosshair distance at CONTACT.
      const out = new Float64Array(6);
      cutPose(out, cut, 0);
      const contactFrame = poseToFrame(out, 0, B.hit);
      const xPx = crosshairDistPx(contactFrame);
      const xLimit = move === 'heavyOverhead' ? 5 : move === 'heavyUp' ? 130 : 100;
      expect(xPx).toBeLessThanOrEqual(xLimit);

      if (move === 'heavyUp') {
        // Tip crosses crosshair height (y = H / 2) within 35 ms after blow.
        let crossedAtMs = Infinity;
        const hitT = strikeFrames[hitIdx]!.t;
        for (let i = hitIdx; i < strikeFrames.length - 1; i++) {
          const y0 = screen(tipPt(strikeFrames[i]!)).y;
          const y1 = screen(tipPt(strikeFrames[i + 1]!)).y;
          if ((y0 - H / 2) * (y1 - H / 2) <= 0) {
            crossedAtMs = (strikeFrames[i + 1]!.t - hitT) * 1000;
            break;
          }
        }
        expect(crossedAtMs).toBeLessThanOrEqual(35);
      }

      // 60 fps checks: peak hilt speed in last 2 frames before blow, dead-still hold < 1 mm/frame.
      const fr60 = playHeavyFromLoad(move, 1.2, 60).strikeFrames;
      const hit60 = fr60.findIndex(f => f.ct >= B.hit);
      const load60 = fr60.findIndex(f => f.ct >= B.load);
      const stop60 = fr60.findIndex(f => f.ct >= B.stop);
      let maxSpd = 0;
      let maxSpdIdx = -1;
      for (let i = Math.max(1, load60); i <= stop60; i++) {
        const d = fr60[i]!.h.distanceTo(fr60[i - 1]!.h);
        if (d > maxSpd) {
          maxSpd = d;
          maxSpdIdx = i;
        }
      }
      // Fastest frame is one of the last two into the blow (within 20 ms of contact on the clip's own clock).
      const dtToBlowMs = Math.abs((fr60[maxSpdIdx]!.ct - B.hit) * HEAVY_CUTS[move].len * 1000);
      expect(dtToBlowMs).toBeLessThanOrEqual(20);
      expect(maxSpdIdx).toBeLessThanOrEqual(hit60 + 1);

      // Dead-still hold (< 1 mm/frame): settle..set for right/left/up; 300..330 ms (post-shudder) for heavyOverhead.
      const holdStartP = move === 'heavyOverhead' ? 300 / 600 : B.settle;
      let maxHoldMm = 0;
      for (let i = 1; i < fr60.length; i++) {
        if (fr60[i - 1]!.p >= holdStartP + 1e-4 && fr60[i]!.p <= B.set - 1e-4) {
          maxHoldMm = Math.max(maxHoldMm, fr60[i]!.h.distanceTo(fr60[i - 1]!.h) * 1000);
        }
      }
      expect(maxHoldMm).toBeLessThan(1);
    },
  );
});

describe('three light stabs and heavyThrust (Section 5.2)', () => {
  it.each(['stab1', 'stab2', 'stab3', 'heavyThrust'] as const)(
    '%s: zero roll, tip locked on crosshair through lunge and hold, fastest into blow',
    move => {
      const S = THRUSTS[move];
      const spec = THRUST_MOVES[move];
      const { strikeFrames } = playThrust(move, 240, move === 'heavyThrust' ? 1.2 : 0);

      let maxTipLungePx = 0;
      let maxTipHoldPx = 0;
      let rollSum = 0;
      const centre = new THREE.Vector2(W / 2, H / 2);

      for (let i = 1; i < strikeFrames.length; i++) {
        const prev = strikeFrames[i - 1]!;
        const cur = strikeFrames[i]!;
        const tipDist = screen(tipPt(cur)).distanceTo(centre);
        if (cur.p >= S.cock && cur.p <= S.hit) maxTipLungePx = Math.max(maxTipLungePx, tipDist);
        if (cur.p >= S.hit && cur.p <= S.hold) maxTipHoldPx = Math.max(maxTipHoldPx, tipDist);
        if (prev.p >= S.load && cur.p <= S.in) rollSum += rollStepDeg(prev, cur);
      }
      // stab1, stab2, heavyThrust meet <= 27 px from STILL to tip arrival.
      // stab3's planned PULLED BACK pose (Section 4.1 table: tip (51, 55) = 43.9 px at s = -0.34) cannot reach <= 27 px
      // within Section 5.5's 0.04 m hilt limit, so per Section 5.5 we keep the plan's pose and verify arrival <= 5 px.
      if (move === 'stab3') {
        expect(maxTipLungePx).toBeLessThanOrEqual(45);
        const arriveFrame = strikeFrames.reduce((b, x) => (Math.abs(x.p - S.hit) < Math.abs(b.p - S.hit) ? x : b), strikeFrames[0]!);
        expect(screen(tipPt(arriveFrame)).distanceTo(centre)).toBeLessThanOrEqual(5);
      } else {
        expect(maxTipLungePx).toBeLessThanOrEqual(27);
      }
      expect(maxTipHoldPx).toBeLessThanOrEqual(45);
      expect(Math.abs(rollSum)).toBeLessThanOrEqual(2);

      // Peak hilt speed at 60 fps in last 20 ms before blow.
      const fr60 = playThrust(move, 60, move === 'heavyThrust' ? 1.2 : 0).strikeFrames;
      const load60 = fr60.findIndex(f => f.p >= S.load);
      const in60 = fr60.findIndex(f => f.p >= S.in);
      let maxSpd = 0;
      let maxSpdIdx = -1;
      for (let i = Math.max(1, load60); i <= in60; i++) {
        const d = fr60[i]!.h.distanceTo(fr60[i - 1]!.h);
        if (d > maxSpd) {
          maxSpd = d;
          maxSpdIdx = i;
        }
      }
      const dtToBlowMs = Math.abs((fr60[maxSpdIdx]!.p - S.hit) * spec.len * 1000);
      expect(dtToBlowMs).toBeLessThanOrEqual(20);
    },
  );

  it('heavyThrust meets v2 pull-back (>= 0.43 m) and full-extension stroke (air >= 0.95 m / z <= -0.88, buried >= 1.05 m / z <= -0.98)', () => {
    const holdH = new THREE.Vector3(KATANA_POSES.loadThrust[0]!, KATANA_POSES.loadThrust[1]!, KATANA_POSES.loadThrust[2]!);
    const backH = new THREE.Vector3(KATANA_POSES.heavyThrust.load[0]!, KATANA_POSES.heavyThrust.load[1]!, KATANA_POSES.heavyThrust.load[2]!);
    const buriedH = new THREE.Vector3(KATANA_POSES.heavyThrust.end[0]!, KATANA_POSES.heavyThrust.end[1]!, KATANA_POSES.heavyThrust.end[2]!);
    const pullBack = holdH.distanceTo(backH);
    expect(pullBack).toBeGreaterThanOrEqual(0.43);

    // Air drive end from simulated clip (no sink).
    const { strikeFrames } = playThrust('heavyThrust', 240, 1.2);
    const S = THRUSTS.heavyThrust;
    const airEnd = strikeFrames.reduce((b, x) => (Math.abs(x.p - S.in) < Math.abs(b.p - S.in) ? x : b), strikeFrames[0]!);
    const strokeAir = backH.distanceTo(airEnd.h);
    expect(strokeAir).toBeGreaterThanOrEqual(0.95);
    expect(-airEnd.h.z).toBeGreaterThanOrEqual(0.88);

    // Buried full extension (`arrive + bury`).
    const strokeBuried = backH.distanceTo(buriedH);
    expect(strokeBuried).toBeGreaterThanOrEqual(1.05);
    expect(-buriedH.z).toBeGreaterThanOrEqual(0.98);
  });

  it('spaces stab1->stab2 and stab2->stab3 arrival guards by at least 250 px each', () => {
    const g1 = screen(guardPt(poseToFrame(KATANA_POSES.stab1.contact, 0, 0)));
    const g2 = screen(guardPt(poseToFrame(KATANA_POSES.stab2.contact, 0, 0)));
    const g3 = screen(guardPt(poseToFrame(KATANA_POSES.stab3.contact, 0, 0)));
    expect(g1.distanceTo(g2)).toBeGreaterThanOrEqual(250);
    expect(g2.distanceTo(g3)).toBeGreaterThanOrEqual(250);
  });
});

describe('five loads, release transitions, and cancel (Section 5.2)', () => {
  const dirs: readonly SwordLoad[] = ['up', 'overhead', 'left', 'right', 'thrust'];
  const moveOf: Record<SwordLoad, SwordMove> = {
    up: 'heavyUp',
    overhead: 'heavyOverhead',
    left: 'heavyLeft',
    right: 'heavyRight',
    thrust: 'heavyThrust',
  };
  const lenOf: Record<SwordLoad, readonly [number, number]> = {
    up: [0.52, 135 / 520],
    overhead: [0.60, 160 / 600],
    left: [0.56, 150 / 560],
    right: [0.56, 150 / 560],
    thrust: [0.62, 150 / 620],
  };

  it.each(dirs)('load %s: creeps within v2 target range then stops, releases with no pop, and cancels to REST within 170 ms', dir => {
    // 1. Creep travel from T = 0.16..0.90 (and T = 0.20..0.90), then constant after 0.9 s (excluding tremor).
    const out = new Float64Array(6);
    let creepFromEntryCm = 0;
    if (dir === 'thrust') {
      creepFromEntryCm = LOAD.thrust.creep * 100;
    } else {
      const cut = KATANA_CUTS[moveOf[dir] as HeavyCut];
      const spec = LOAD[dir];
      cutPose(out, cut, cut.from * spec.share);
      const p0 = new THREE.Vector3(out[0]!, out[1]!, out[2]!);
      cutPose(out, cut, cut.from * (spec.share + spec.creep));
      const p1 = new THREE.Vector3(out[0]!, out[1]!, out[2]!);
      creepFromEntryCm = p0.distanceTo(p1) * 100;
    }
    if (dir === 'thrust') {
      expect(creepFromEntryCm).toBeGreaterThanOrEqual(24);
      expect(creepFromEntryCm).toBeLessThanOrEqual(28);
    } else if (dir === 'overhead') {
      expect(creepFromEntryCm).toBeGreaterThanOrEqual(2);
      expect(creepFromEntryCm).toBeLessThanOrEqual(12);
    } else {
      expect(creepFromEntryCm).toBeGreaterThanOrEqual(3);
      expect(creepFromEntryCm).toBeLessThanOrEqual(12);
    }

    // 2. Tip lock during thrust load with tremor active (T = 0.5..1.5 s).
    if (dir === 'thrust') {
      resetClip();
      const a = new Anim();
      a.dt = DT;
      a.swing = 'load';
      a.load = 'thrust';
      a.swingSeconds = 1;
      const centre = new THREE.Vector2(W / 2, H / 2);
      let maxTipPx = 0;
      for (let i = 1; i <= 90; i++) {
        a.swingP = i * DT;
        const f = stepClip(a, i * DT);
        if (a.swingP >= 0.5) maxTipPx = Math.max(maxTipPx, screen(tipPt(f)).distanceTo(centre));
      }
      expect(maxTipPx).toBeLessThanOrEqual(9);
    }

    // 3. Load to strike: frame-0 jump at release <= frame-1 jump (no pop), both from full hold and mid-entry quick release.
    for (const holdSec of [1.2, 0.08]) {
      resetClip();
      const a = new Anim();
      a.dt = DT;
      a.swing = 'load';
      a.load = dir;
      a.swingSeconds = 1;
      let t = 0;
      let lastLoad!: Frame;
      for (let i = 1; i <= Math.round(holdSec * HZ); i++) {
        t += DT;
        a.swingP = i * DT;
        lastLoad = stepClip(a, t);
      }
      const [len, impact] = lenOf[dir];
      a.swing = moveOf[dir];
      a.load = null;
      a.swingSeconds = len;
      a.impact = impact;
      t += DT;
      a.swingP = DT / len;
      const f0 = stepClip(a, t);
      t += DT;
      a.swingP = (2 * DT) / len;
      const f1 = stepClip(a, t);
      const jump0 = f0.h.distanceTo(lastLoad.h);
      const jump1 = f1.h.distanceTo(f0.h);
      expect(jump0).toBeLessThanOrEqual(jump1 + 1e-4);
    }

    // 4. Cancel: back at REST within 170 ms, no pop.
    resetClip();
    const a = new Anim();
    a.dt = DT;
    a.swing = 'load';
    a.load = dir;
    a.swingSeconds = 1;
    let t = 0;
    let lastLoad!: Frame;
    for (let i = 1; i <= 36; i++) {
      t += DT;
      a.swingP = i * DT;
      lastLoad = stepClip(a, t);
    }
    a.swing = null;
    a.load = null;
    t += DT;
    const c0 = stepClip(a, t);
    t += DT;
    const c1 = stepClip(a, t);
    expect(c0.h.distanceTo(lastLoad.h)).toBeLessThanOrEqual(c1.h.distanceTo(c0.h) + 1e-4);
    let endFrame = c1;
    for (let i = 3; i <= 10; i++) {
      t += DT;
      endFrame = stepClip(a, t);
    }
    // 10 frames at 60 fps = 166.7 ms <= 170 ms.
    const restPos = new THREE.Vector3(REST[0], REST[1], REST[2]);
    expect(endFrame.h.distanceTo(restPos)).toBeLessThan(1e-3);
  });
});

describe('parry from rest, chained parry, and parryWhiff (Sections 4.5, 4.6, 5.2)', () => {
  it('plays parry from rest for the full 280 ms and handles a chained second parry cleanly', () => {
    resetClip();
    const a = new Anim();
    a.dt = DT;
    let t = 0.05;
    stepClip(a, t); // rest frame

    // Trigger parry from rest (a.swing === null).
    a.deflect.n++;
    a.deflect.x = 0.02;
    a.deflect.y = 0.05;
    a.deflect.z = -0.6;
    a.deflect.parry = true;
    a.parry = 0;
    a.parrySeconds = 0.16;

    const parryPos = new THREE.Vector3(PARRY[0], PARRY[1], PARRY[2]);
    const restPos = new THREE.Vector3(REST[0], REST[1], REST[2]);
    let atHold = 0;
    let atReturn = 0;
    let finalFrame!: Frame;

    for (let i = 0; i < 20; i++) {
      const f = stepClip(a, t);
      const elapsed = i * DT;
      if (elapsed <= 0.115 && f.h.distanceTo(parryPos) < 0.01) atHold++;
      if (elapsed >= 0.15 && elapsed <= 0.25 && f.h.distanceTo(restPos) > 0.02) atReturn++;
      finalFrame = f;
      t += DT;
      if (a.parry >= 0) {
        a.parry += DT / a.parrySeconds;
        if (a.parry >= 1) a.parry = -1;
      }
    }
    expect(atHold).toBeGreaterThanOrEqual(6);
    expect(atReturn).toBeGreaterThanOrEqual(4);
    expect(finalFrame.h.distanceTo(restPos)).toBeLessThan(1e-3);

    // Chained second parry while first is active snaps to a non-home guard, then returns to REST.
    a.deflect.n++;
    a.deflect.parry = true;
    stepClip(a, t);
    t += DT * 4;
    a.deflect.n++;
    a.deflect.parry = true;
    const fChain = stepClip(a, t);
    expect(getActiveGuardId()).not.toBe('home');
    expect(fChain.h.distanceTo(parryPos)).toBeGreaterThan(0.05);
    for (let i = 1; i <= 18; i++) {
      t += DT;
      finalFrame = stepClip(a, t);
    }
    expect(finalFrame.h.distanceTo(restPos)).toBeLessThan(1e-3);
    expect(getActiveGuardId()).toBe('home');
  });

  it('parryWhiff hits CHECK at 50..110 ms, returns to REST by 220 ms, and never sets holding or changes guard id', () => {
    resetClip();
    const a = new Anim();
    a.dt = DT;
    a.swing = 'parryWhiff';
    a.swingSeconds = 0.22;
    a.swingP = 0;
    const checkPos = new THREE.Vector3(CHECK[0], CHECK[1], CHECK[2]);
    const restPos = new THREE.Vector3(REST[0], REST[1], REST[2]);
    let hitCheck = false;
    let lastFrame!: Frame;

    for (let i = 1; i <= 14; i++) {
      const t = i * DT;
      a.swingP = t / 0.22;
      const f = stepClip(a, t);
      expect(getActiveGuardId()).toBe('home');
      expect(isGuardHolding()).toBe(false);
      expect(a.charge).toBe(0);
      if (t >= 0.05 && t <= 0.11 && f.h.distanceTo(checkPos) < 1e-3) hitCheck = true;
      lastFrame = f;
    }
    expect(hitCheck).toBe(true);
    expect(lastFrame.h.distanceTo(restPos)).toBeLessThan(1e-3);
  });
});

describe('on-screen hilt depth and both hands on grip (Section 5.2)', () => {
  it('never brings an on-screen hilt closer than 0.22 m and keeps both palms within 1 cm of gripR/gripL', () => {
    const { checkPalmErrCm } = makeRealSwordArms();
    let minOnScreenDepth = Infinity;
    let maxPalmErrCm = 0;

    const inspect = (fr: Frame[]) => {
      for (const f of fr) {
        const s = screen(f.h);
        const onScreen = s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H;
        if (onScreen && f.h.z < 0) minOnScreenDepth = Math.min(minOnScreenDepth, -f.h.z);
        const { errR, errL } = checkPalmErrCm(f.raw);
        maxPalmErrCm = Math.max(maxPalmErrCm, errR, errL);
      }
    };

    for (const move of ['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const) {
      const { loadFrames, strikeFrames } = playHeavyFromLoad(move, 1.0, 60);
      inspect(loadFrames);
      inspect(strikeFrames);
    }
    for (const move of ['stab1', 'stab2', 'stab3', 'heavyThrust'] as const) {
      const { loadFrames, strikeFrames } = playThrust(move, 60, move === 'heavyThrust' ? 1.0 : 0);
      inspect(loadFrames);
      inspect(strikeFrames);
    }

    // Also inspect parryWhiff.
    resetClip();
    const a = new Anim();
    a.dt = DT;
    a.swing = 'parryWhiff';
    a.swingSeconds = 0.22;
    const whiffFrames: Frame[] = [];
    for (let i = 1; i <= 14; i++) {
      a.swingP = (i * DT) / 0.22;
      whiffFrames.push(stepClip(a, i * DT));
    }
    inspect(whiffFrames);

    expect(minOnScreenDepth).toBeGreaterThanOrEqual(0.22);
    expect(maxPalmErrCm).toBeLessThanOrEqual(1.0);
  });

  it('keeps both sleeve ends out of view at HOLD, COIL, CONTACT, END and heavyThrust full extensions (v2)', () => {
    const { checkSleeveEnds } = makeRealSwordArms();
    const keyPoses: Array<readonly [string, ArrayLike<number>]> = [
      ['heavyUp HOLD', KATANA_POSES.loadUp],
      ['heavyUp COIL', KATANA_POSES.heavyUp.load],
      ['heavyUp CONTACT', KATANA_POSES.heavyUp.contact],
      ['heavyUp END', KATANA_POSES.heavyUp.end],
      ['heavyOverhead HOLD', KATANA_POSES.loadOverhead],
      ['heavyOverhead TOP', KATANA_POSES.heavyOverhead.load],
      ['heavyOverhead CONTACT', KATANA_POSES.heavyOverhead.contact],
      ['heavyOverhead END', KATANA_POSES.heavyOverhead.end],
      ['heavyThrust HOLD', KATANA_POSES.loadThrust],
      ['heavyThrust COIL', KATANA_POSES.heavyThrust.load],
      ['heavyThrust CONTACT', KATANA_POSES.heavyThrust.contact],
      ['heavyThrust BURIED END', KATANA_POSES.heavyThrust.end],
    ];
    // Also check heavyThrust air full extension (`in`).
    const { strikeFrames } = playThrust('heavyThrust', 120, 1.2);
    const S = THRUSTS.heavyThrust;
    const airEnd = strikeFrames.reduce((b, x) => (Math.abs(x.p - S.in) < Math.abs(b.p - S.in) ? x : b), strikeFrames[0]!);
    keyPoses.push(['heavyThrust AIR END', airEnd.raw]);

    for (const [label, pose] of keyPoses) {
      const { inViewR, inViewL } = checkSleeveEnds(pose);
      expect(inViewR, `${label} right sleeve end in view`).toBe(false);
      expect(inViewL, `${label} left sleeve end in view`).toBe(false);
    }
  });

  it('keeps the overhead pommel or blade visible, and steel in view on the rising cut and thrust', () => {
    for (const move of ['heavyUp', 'heavyOverhead'] as const) {
      const { loadFrames, strikeFrames } = playHeavyFromLoad(move, 1.2, 60);
      const B = KATANA_BEATS[move];
      const includeHilt = move === 'heavyOverhead';
      for (const f of loadFrames) {
        if (f.p >= 0.16) expect(bladeInView(f, includeHilt), `${move} load p=${f.p.toFixed(3)}`).toBe(true);
      }
      for (const f of strikeFrames) {
        if (f.p <= B.set) expect(bladeInView(f, includeHilt), `${move} strike p=${f.p.toFixed(3)}`).toBe(true);
      }
    }
    const { loadFrames, strikeFrames } = playThrust('heavyThrust', 60, 1.2);
    const S = THRUSTS.heavyThrust;
    for (const f of loadFrames) {
      if (f.p >= 0.16) expect(bladeInView(f), `heavyThrust load p=${f.p.toFixed(3)}`).toBe(true);
    }
    for (const f of strikeFrames) {
      if (f.p <= S.out) expect(bladeInView(f), `heavyThrust strike p=${f.p.toFixed(3)}`).toBe(true);
    }
  });
});

describe('fully charged katana heavy animations', () => {
  it('switches to charged animations at HEAVY_CHARGED_THRESHOLD and leaves uncharged heavies unchanged below it', () => {
    for (const move of ['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const) {
      const base = playHeavyFromLoad(move, 1.0, 60, 0).strikeFrames;
      const below = playHeavyFromLoad(move, 1.0, 60, HEAVY_CHARGED_THRESHOLD - 0.01).strikeFrames;
      const at = playHeavyFromLoad(move, 1.0, 60, HEAVY_CHARGED_THRESHOLD).strikeFrames;
      const full = playHeavyFromLoad(move, 1.0, 60, 1).strikeFrames;

      for (let i = 0; i < base.length; i++) {
        expect(below[i]!.h.distanceTo(base[i]!.h)).toBeLessThan(1e-6);
        expect(at[i]!.h.distanceTo(full[i]!.h)).toBeLessThan(1e-6);
      }
      // At follow-through stop, charged and uncharged differ markedly.
      const stopIdx = Math.round(KATANA_CHARGED_BEATS[move].stop * full.length);
      expect(full[stopIdx]!.h.distanceTo(base[stopIdx]!.h)).toBeGreaterThan(0.15);
    }

    const thBase = playThrust('heavyThrust', 60, 1.0, 0).strikeFrames;
    const thBelow = playThrust('heavyThrust', 60, 1.0, HEAVY_CHARGED_THRESHOLD - 0.01).strikeFrames;
    const thAt = playThrust('heavyThrust', 60, 1.0, HEAVY_CHARGED_THRESHOLD).strikeFrames;
    const thFull = playThrust('heavyThrust', 60, 1.0, 1).strikeFrames;
    for (let i = 0; i < thBase.length; i++) {
      expect(thBelow[i]!.h.distanceTo(thBase[i]!.h)).toBeLessThan(1e-6);
      expect(thAt[i]!.h.distanceTo(thFull[i]!.h)).toBeLessThan(1e-6);
    }
    const coilIdx = Math.round(CHARGED_THRUSTS.heavyThrust.load * thFull.length);
    expect(thFull[coilIdx]!.h.distanceTo(thBase[coilIdx]!.h)).toBeGreaterThan(0.12);
  });

  it.each(['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const)(
    '%s (charged): swings way harder and slashes all the way through vs uncharged',
    move => {
      const unchargedCut = KATANA_CUTS[move];
      const chargedCut = KATANA_CHARGED_CUTS[move];
      const out = new Float64Array(6);

      const measureArc = (cut: Cut) => {
        const N = 120;
        let handArc = 0;
        let bladeSweepDeg = 0;
        let followBladeDeg = 0;
        let prev: Frame | null = null;
        for (let i = 0; i <= N; i++) {
          const ang = cut.from + (cut.to - cut.from) * (i / N);
          cutPose(out, cut, ang);
          const f = poseToFrame(out, i / N, i / N);
          if (prev) {
            handArc += f.h.distanceTo(prev.h);
            const dDeg = Math.acos(THREE.MathUtils.clamp(prev.b.dot(f.b), -1, 1)) * DEG;
            bladeSweepDeg += dDeg;
            if (ang > 0) followBladeDeg += dDeg;
          }
          prev = f;
        }
        cutPose(out, cut, cut.to);
        const endF = poseToFrame(out, 1, 1);
        return { handArc, bladeSweepDeg, followBladeDeg, endF };
      };

      const u = measureArc(unchargedCut);
      const c = measureArc(chargedCut);

      // Dramatically bigger blade sweep, follow-through past contact, and hand travel.
      expect(c.bladeSweepDeg - u.bladeSweepDeg).toBeGreaterThanOrEqual(55);
      expect(c.bladeSweepDeg).toBeGreaterThanOrEqual(140);
      expect(c.followBladeDeg - u.followBladeDeg).toBeGreaterThanOrEqual(40);
      expect(c.handArc).toBeGreaterThan(u.handArc * 1.25);

      // Peak tip speed during the strike is noticeably higher when fully charged.
      const uFrames = playHeavyFromLoad(move, 1.2, 240, 0).strikeFrames;
      const cFrames = playHeavyFromLoad(move, 1.2, 240, 1).strikeFrames;
      const peakTipSpeed = (fr: Frame[], loadT: number, stopT: number) => {
        let peak = 0;
        for (let i = 1; i < fr.length; i++) {
          if (fr[i]!.p < loadT || fr[i]!.p > stopT) continue;
          peak = Math.max(peak, tipPt(fr[i]!).distanceTo(tipPt(fr[i - 1]!)) / (fr[i]!.t - fr[i - 1]!.t));
        }
        return peak;
      };
      const uPeak = peakTipSpeed(uFrames, KATANA_BEATS[move].load, KATANA_BEATS[move].stop);
      const cPeak = peakTipSpeed(cFrames, KATANA_CHARGED_BEATS[move].load, KATANA_CHARGED_BEATS[move].stop);
      expect(cPeak).toBeGreaterThan(uPeak * 1.2);

      // Follow-through drives all the way through the viewport instead of stopping halfway.
      const endHilt = screen(c.endF.h);
      if (move === 'heavyRight') expect(endHilt.x).toBeLessThan(0);
      if (move === 'heavyLeft') expect(endHilt.x).toBeGreaterThan(W);
      if (move === 'heavyUp') expect(endHilt.y / H).toBeLessThanOrEqual(0.05);
      if (move === 'heavyOverhead') {
        expect(endHilt.y).toBeGreaterThan(H);
        const endPitchDeg = Math.atan2(c.endF.b.y, -c.endF.b.z) * DEG;
        expect(endPitchDeg).toBeLessThanOrEqual(-85);
      }
    },
  );

  it.each(['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const)(
    '%s (charged): zero flat leading, zero roll, in cutting plane, accurate contact, smooth load release and REST recovery',
    move => {
      const { loadFrames, strikeFrames } = playHeavyFromLoad(move, 1.2, 240, 1);
      const B = KATANA_CHARGED_BEATS[move];
      const cut = KATANA_CHARGED_CUTS[move];
      const n = new THREE.Vector3(...cut.n);

      // Smooth release from load (no frame-0 pop).
      const lastLoad = loadFrames[loadFrames.length - 1]!;
      const jump0 = strikeFrames[0]!.h.distanceTo(lastLoad.h);
      const jump1 = strikeFrames[1]!.h.distanceTo(strikeFrames[0]!.h);
      expect(jump0).toBeLessThanOrEqual(jump1 + 1e-3);

      const loadIdx = strikeFrames.findIndex(f => f.ct >= B.load);
      const hitIdx = strikeFrames.findIndex(f => f.ct >= B.hit);
      const stopIdx = strikeFrames.findIndex(f => f.ct >= B.stop);
      expect(loadIdx).toBeGreaterThan(0);
      expect(hitIdx).toBeGreaterThan(loadIdx);
      expect(stopIdx).toBeGreaterThan(hitIdx);

      let maxFlatDeg = 0;
      let maxPlaneDeg = 0;
      let maxRollDeg = 0;
      let minEdgeDot = Infinity;
      let peakSpeed = 0;
      let peakCt = 0;

      for (let i = loadIdx + 1; i <= stopIdx; i++) {
        const f = strikeFrames[i]!;
        const prev = strikeFrames[i - 1]!;
        const planeDeg = Math.asin(THREE.MathUtils.clamp(Math.abs(f.b.dot(n)), 0, 1)) * DEG;
        maxPlaneDeg = Math.max(maxPlaneDeg, planeDeg);
        maxRollDeg = Math.max(maxRollDeg, Math.abs(rollStepDeg(prev, f)));

        const dMid = midPt(f).sub(midPt(prev));
        const speed = dMid.length() / (f.t - prev.t);
        if (speed > peakSpeed) {
          peakSpeed = speed;
          peakCt = f.ct;
        }
        if (dMid.length() > 1e-4) {
          const dir = dMid.clone().normalize();
          const flatN = new THREE.Vector3().crossVectors(f.b, f.e).normalize();
          maxFlatDeg = Math.max(maxFlatDeg, Math.abs(Math.asin(THREE.MathUtils.clamp(dir.dot(flatN), -1, 1))) * DEG);
          if (i <= hitIdx) minEdgeDot = Math.min(minEdgeDot, f.e.dot(dir));
        }
      }

      expect(maxFlatDeg).toBeLessThanOrEqual(3.0);
      expect(maxPlaneDeg).toBeLessThanOrEqual(1.0);
      expect(maxRollDeg).toBeLessThanOrEqual(2.0);
      expect(minEdgeDot).toBeGreaterThan(0);

      // Peak speed near contact.
      expect(Math.abs(peakCt - B.hit)).toBeLessThanOrEqual(0.06);

      // Blade passes through crosshair at exact CONTACT pose (matching uncharged Section 5.2 limits).
      const out = new Float64Array(6);
      cutPose(out, cut, 0);
      const contactFrame = poseToFrame(out, 0, B.hit);
      const xLimit = move === 'heavyOverhead' ? 5 : move === 'heavyUp' ? 130 : 100;
      expect(crosshairDistPx(contactFrame)).toBeLessThanOrEqual(xLimit);

      // Dead-still hold before `set` (after overhead shudder dies out at 305/600).
      const stillStart = move === 'heavyOverhead' ? 308 / 600 : B.settle + 0.01;
      const stillEnd = B.set - 0.005;
      const stillFrames = strikeFrames.filter(f => f.p >= stillStart && f.p <= stillEnd);
      expect(stillFrames.length).toBeGreaterThan(2);
      for (let i = 1; i < stillFrames.length; i++) {
        expect(stillFrames[i]!.h.distanceTo(stillFrames[i - 1]!.h)).toBeLessThan(1e-3);
      }

      // Clean recovery to REST with no NaNs and no sudden orientation flips.
      for (let i = 0; i < strikeFrames.length; i++) {
        for (const v of strikeFrames[i]!.raw) expect(Number.isFinite(v)).toBe(true);
      }
      const restPos = new THREE.Vector3(REST[0], REST[1], REST[2]);
      expect(strikeFrames[strikeFrames.length - 1]!.h.distanceTo(restPos)).toBeLessThan(1e-3);

      // Charged heavyOverhead remains dead centered through `set`.
      if (move === 'heavyOverhead') {
        let maxAbsX = 0;
        for (const f of strikeFrames) {
          if (f.p <= B.set) maxAbsX = Math.max(maxAbsX, Math.abs(f.h.x), Math.abs(guardPt(f).x), Math.abs(tipPt(f).x));
        }
        expect(maxAbsX).toBeLessThanOrEqual(0.001);
      }
    },
  );

  it('heavyThrust (charged): deeper coil, longer air/buried lunge, locked crosshair, and smooth load release', () => {
    const S0 = THRUSTS.heavyThrust;
    const S1 = CHARGED_THRUSTS.heavyThrust;
    expect(S1.back).toBeGreaterThan(S0.back + 0.12);
    expect(S1.back + S1.arrive + S1.air).toBeGreaterThan(S0.back + S0.arrive + S0.air + 0.22);
    expect(S1.back + S1.arrive + S1.bury).toBeGreaterThanOrEqual(S0.back + S0.arrive + S0.bury + 0.20);

    const uncharged = playThrust('heavyThrust', 120, 1.2, 0);
    const charged = playThrust('heavyThrust', 120, 1.2, 1);

    // Smooth release from load('thrust') with no pop.
    const lastLoad = charged.loadFrames[charged.loadFrames.length - 1]!;
    const jump0 = charged.strikeFrames[0]!.h.distanceTo(lastLoad.h);
    const jump1 = charged.strikeFrames[1]!.h.distanceTo(charged.strikeFrames[0]!.h);
    expect(jump0).toBeLessThanOrEqual(jump1 + 1e-3);

    // Peak lunge speed is higher than uncharged, and tip stays locked on crosshair during lunge.
    const peakZSpeed = (fr: Frame[], lo: number, hi: number) => {
      let peak = 0;
      for (let i = 1; i < fr.length; i++) {
        if (fr[i]!.p < lo || fr[i]!.p > hi) continue;
        peak = Math.max(peak, Math.abs(fr[i]!.h.z - fr[i - 1]!.h.z) / (fr[i]!.t - fr[i - 1]!.t));
      }
      return peak;
    };
    expect(peakZSpeed(charged.strikeFrames, S1.load, S1.hit)).toBeGreaterThan(
      peakZSpeed(uncharged.strikeFrames, S0.load, S0.hit) * 1.4,
    );

    const center = new THREE.Vector2(W / 2, H / 2);
    for (const f of charged.strikeFrames) {
      if (f.p >= S1.load && f.p <= S1.hit) {
        expect(screen(tipPt(f)).distanceTo(center)).toBeLessThanOrEqual(5);
      }
    }

    const restPos = new THREE.Vector3(REST[0], REST[1], REST[2]);
    expect(charged.strikeFrames[charged.strikeFrames.length - 1]!.h.distanceTo(restPos)).toBeLessThan(1e-3);
  });

  it('keeps both palms within 1 cm of grips, on-screen hilt depth >= 0.22 m, and both sleeve ends out of view on all 5 charged heavies', () => {
    const { checkPalmErrCm, checkSleeveEnds } = makeRealSwordArms();
    let minOnScreenDepth = Infinity;
    let maxPalmErrCm = 0;

    const inspect = (label: string, fr: Frame[]) => {
      for (const f of fr) {
        const s = screen(f.h);
        const onScreen = s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H;
        if (onScreen && f.h.z < 0) minOnScreenDepth = Math.min(minOnScreenDepth, -f.h.z);
        const { errR, errL } = checkPalmErrCm(f.raw);
        maxPalmErrCm = Math.max(maxPalmErrCm, errR, errL);
        const { inViewR, inViewL } = checkSleeveEnds(f.raw);
        expect(inViewR, `${label} p=${f.p.toFixed(3)} right sleeve end in view`).toBe(false);
        expect(inViewL, `${label} p=${f.p.toFixed(3)} left sleeve end in view`).toBe(false);
      }
    };

    for (const move of ['heavyRight', 'heavyLeft', 'heavyUp', 'heavyOverhead'] as const) {
      const { loadFrames, strikeFrames } = playHeavyFromLoad(move, 1.0, 60, 1);
      inspect(`${move} load`, loadFrames);
      inspect(`${move} charged`, strikeFrames);
    }
    const { loadFrames, strikeFrames } = playThrust('heavyThrust', 60, 1.0, 1);
    inspect('heavyThrust load', loadFrames);
    inspect('heavyThrust charged', strikeFrames);

    // Also check buried full extension pose of charged heavyThrust.
    const buried = KATANA_CHARGED_POSES.heavyThrust.end;
    const { errR, errL } = checkPalmErrCm(buried);
    maxPalmErrCm = Math.max(maxPalmErrCm, errR, errL);
    const { inViewR, inViewL } = checkSleeveEnds(buried);
    expect(inViewR, 'heavyThrust charged buried right sleeve end in view').toBe(false);
    expect(inViewL, 'heavyThrust charged buried left sleeve end in view').toBe(false);

    expect(minOnScreenDepth).toBeGreaterThanOrEqual(0.22);
    expect(maxPalmErrCm).toBeLessThanOrEqual(1.0);
  });
});


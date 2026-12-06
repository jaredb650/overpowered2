/**
 * Skewer and lift (scenes/katanaSkewer.ts, katana plan section 7.4): its times and tracks against the contract,
 * the blade's geometry (wind-up 10 cm short of belly, straight thrust along the blade, through belly during dip/lift/hold,
 * sideways rip out through his left flank never toward the player, elliptical-cylinder skin clip, zero roll),
 * both hands on the real arms across Trooper/Warden/Sniper, the hooks with steel and with the energy blade,
 * tearOpen geometry (>= 0.28 m opening, one piece, no waist tear from kill force 15), and the whole scene on the real Outpost.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { newTearPlan, tearPlan } from '../../../../gore/katana';
import { makeCtx } from '../../../../sandbox/harness';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { ExecHands, inView, palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladePose, poseKatana, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { tearsWaist } from '../../../blast';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { armCheck } from '../armCheck';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { REACH, bodyDir, checkScene, sampleCamera, victimPoint, type SceneApi, type V3 } from '../scene';
import skewer, {
  CALL_SOUNDS, COIL_START, DRAW, HELD, HOLD, IN, KILL, LEFT_FROM, LEFT_ON, LENGTH, LIFT_END, LIFT_HEIGHT, LIFT_START,
  MONO_ALONG, PARAMS, SHAKE_AT, SHOW, SLASH_END, SLASH_START, STAND_DIST, TEAR_FROM_OFF, TEAR_TO_OFF, THRUST,
  THRUST_END, THRUST_PULL, TIP_ALONG, TRAIL_OFF, TURN, UNCLIP, WIND, WIND_GAP, clipAt, skewerFrame, skewerPose,
  type SlashSnap,
} from './katanaSkewer';
import { SHAKE, SHAKE_CALL, shakeDrawAt, shakeLength } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const rad = THREE.MathUtils.degToRad;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const tip = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, TIP_ALONG);
const mono = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, MONO_ALONG);

// ---------------------------------------------------------------------------------------------
// The numbers & scene contract
// ---------------------------------------------------------------------------------------------

describe('skewer and lift: its numbers', () => {
  it('is the registry\'s katanaSkewer, real, for stand only, with the katana only', () => {
    expect(SCENES.find(s => s.id === 'katanaSkewer')).toBe(skewer);
    expect(skewer.placeholder).toBeFalsy();
    expect(skewer.bodies).toEqual(['stand']);
    expect(skewer.weapons).toEqual(['sword']);
    expect(skewer.blade).toBe(true);
    expect(skewer.fov).toBe(78);
    expect(skewer.framing.stand).toEqual({ dist: STAND_DIST, aim: 'sternum', drop: 0 });
  });

  it('keeps the scene contract (K22)', () => {
    expect(checkScene(skewer, sounds)).toEqual([]);
  });

  it('times: shown 0.18, wind-up still to 0.34, thrust 0.34..0.42 (in 0.38), lift 0.52..0.78, coil 0.92..1.00, slash 1.00..1.08 (kill 1.04), shake 1.30, draw 1.80, free 1.95 (K1)', () => {
    expect(SHOW).toBe(0.18);
    expect(THRUST - WIND).toBeGreaterThanOrEqual(0.03);
    expect(THRUST - WIND).toBeLessThanOrEqual(0.08);
    expect(THRUST).toBe(0.34);
    expect(IN).toBe(0.38);
    expect(THRUST_END).toBe(0.42);
    expect(LIFT_START).toBe(0.52);
    expect(LIFT_END).toBe(0.78);
    expect(COIL_START).toBe(0.92);
    expect(SLASH_START).toBe(1.00);
    expect(KILL).toBe(1.04);
    expect(UNCLIP).toBe(1.06);
    expect(SLASH_END).toBe(1.08);
    expect(SLASH_END - SLASH_START).toBeGreaterThanOrEqual(0.05);
    expect(SLASH_END - SLASH_START).toBeLessThanOrEqual(0.10 + 1e-9);
    expect(HELD - SLASH_END).toBeGreaterThanOrEqual(0.08);
    expect(SHAKE_AT).toBe(1.30);
    expect(DRAW).toBeCloseTo(1.80, 9);
    expect(LENGTH).toBeCloseTo(1.95, 9);
    expect(skewer.killAt).toBe(KILL);
    expect(skewer.drawAt).toBe(shakeDrawAt(SHAKE_AT));
    expect(skewer.length).toBe(shakeLength(SHAKE_AT));
    expect(skewer.length).toBeLessThanOrEqual(2.1);
    // Cut 0 is a thrust (noStop because it flows into the dip); Cut 1 is a sideways rip out (noWind because it starts from inside him).
    expect(skewer.cuts).toEqual([
      { from: THRUST, to: THRUST_END, thrust: true, tip: 0.28, noStop: true },
      { from: SLASH_START, to: SLASH_END, tip: 0.6, noWind: true },
    ]);
    // The one turn of the blade about its length: the shake's, inside the shake's carry.
    expect(skewer.turns).toHaveLength(1);
    expect(skewer.turns![0]!.from).toBe(SHAKE_AT);
    expect(skewer.turns![0]!.to).toBeLessThan(SHAKE_AT + SHAKE.snap);
  });

  it('one kill in one piece: slash force 15 (never triggers waist tear, no slice), fling right, tearOpen >= 0.28 m', () => {
    const k = skewer.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('abdomen');
    expect(k.at).toBe('belly');
    expect(k.force).toBe(15);
    expect(k.over).toBe(100);
    expect(k.slice).toBeUndefined();
    expect(k.gib).toBeUndefined();
    expect(k.fling).toBeDefined();
    expect(k.fling!.dir[0]).toBeGreaterThan(0);
    // Gore rule: a 15 N*s slash/melee kill never triggers the waist tear.
    expect(tearsWaist(
      { amount: 100, type: 'slash', point: V(0, 1, 0), dir: V(1, 0, 0), force: k.force, source: 'execute_katanaSkewer', region: 'abdomen' },
      'abdomen', k.force, () => 0,
    )).toBe(false);
    // Tear span on a Trooper produces an opening >= 0.28 m (row 9.4).
    const rig = rigFor(archetypeById('trooper'));
    const root = new THREE.Group();
    const bones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      bones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
    });
    root.updateMatrixWorld(true);
    const char = { rig, root, bones } as unknown as CharacterInstance;
    const a = victimPoint(char, 'belly', TEAR_FROM_OFF, new THREE.Vector3());
    const b = victimPoint(char, 'flankL', TEAR_TO_OFF, new THREE.Vector3());
    const mid = victimPoint(char, 'belly', [0, 0, -0.13], new THREE.Vector3());
    const plan = tearPlan(a, b, mid, 1, newTearPlan());
    expect(plan.half * 2).toBeGreaterThanOrEqual(0.28);
  });

  it('every sound is a catalog id (K21) and all wet sounds stay inside hook calls (K20)', () => {
    for (const c of skewer.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    // No wet/flesh/blood sounds in static cues: those go through hooks.cue so energy blade stays dry.
    const wet = new Set(['exec_knife_stab', 'sword_flesh', 'flesh_slosh', 'flesh_tear', 'gib_squelch', 'blood_spill', 'organ_splat', 'blood_drip']);
    for (const c of skewer.cues) {
      if ('sound' in c) expect(wet.has(c.sound), `wet sound ${c.sound} in static cue`).toBe(false);
    }
    expect(skewer.cues.find(c => 'say' in c)).toEqual({ t: 0.05, say: 'victim' });
    expect(skewer.contact).toEqual({ t: IN, at: 'belly', prop: 'katana', socket: 'tip' });
  });

  it('his pose: flare 0 on every key, folds over blade & pushed back 8 cm at 0.38, lifted 0.28 m at 0.78, still for the last 0.10 s (K11)', () => {
    for (const k of skewer.victim) {
      expect(k.shape.flare).toBe(0);
      expect(k.shape.hands).toBe(1);
      expect(k.shape.x!).toBeLessThanOrEqual(0.16);
      expect(k.t).toBeLessThanOrEqual(KILL - 0.10 + 1e-9);
    }
    const atIn = skewer.victim.find(k => k.t === IN)!;
    expect(atIn.pull).toBe(THRUST_PULL);
    expect(atIn.shape.bend).toBe(0.30);
    expect(atIn.shape.head).toBe(0.20);
    const atLift = skewer.victim.find(k => k.t === LIFT_END)!;
    expect(atLift.lift).toBe(LIFT_HEIGHT);
    expect(atLift.pull).toBe(THRUST_PULL);
    expect(atLift.shape.claw).toBe(0.6);
    expect(atLift.shape.tremble).toBe(2.2);
  });

  it('camera dips to +0.08 under him, lifts to -0.04 looking up (+0.12), coils left (+0.10 yaw), pans right (-0.12 yaw), returns level at shake', () => {
    const c = new THREE.Vector3();
    expect(sampleCamera(skewer.camera, 0.20, c).length()).toBe(0);
    expect(sampleCamera(skewer.camera, LIFT_START, c).z).toBeCloseTo(0.08, 6);
    expect(sampleCamera(skewer.camera, LIFT_END, c).z).toBeCloseTo(-0.04, 6);
    expect(sampleCamera(skewer.camera, LIFT_END, c).y).toBeCloseTo(0.12, 6);
    expect(sampleCamera(skewer.camera, SLASH_START, c).x).toBeCloseTo(0.10, 6);
    expect(sampleCamera(skewer.camera, SLASH_END, c).x).toBeCloseTo(-0.12, 6);
    // Still during wind-up hold and after slash stop until HELD.
    for (const [a, b] of [[WIND, THRUST], [SLASH_END, HELD]] as const) {
      const p = sampleCamera(skewer.camera, a, new THREE.Vector3());
      for (let t = a; t <= b; t += 0.01) expect(sampleCamera(skewer.camera, t, c).distanceTo(p)).toBeLessThan(1e-9);
    }
    for (const t of [SHAKE_AT, LENGTH]) expect(sampleCamera(skewer.camera, t, c).length()).toBe(0);
    for (const k of skewer.camera) expect(k.free ?? 0).toBe(0);
  });

  it('locks both grips turned for the flat blade and passes the same hold to the shake', () => {
    expect(TURN).toEqual({ R: true, L: true });
    expect(HOLD).toEqual({ R: true, L: true });
    expect(skewer.props).toEqual([
      { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' },
      { t: SHAKE_AT + SHAKE.hide, prop: 'katana', hand: 'R', show: false },
    ]);
    expect(skewer.left.filter(k => 'grip' in k.at).every(k => (k.at as { socket: string }).socket === 'gripLturn')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Pure blade geometry: wind-up, thrust, lift, sideways rip out, skin clip, roll
// ---------------------------------------------------------------------------------------------

/** Stand-in world matching Trooper at STAND_DIST with live push-back (`THRUST_PULL`) and lift (`LIFT_HEIGHT`). */
function worldAt(t: number, aim: { yaw: number; pitch: number }) {
  const cam = sampleCamera(skewer.camera, t, new THREE.Vector3());
  const eye = V(0, 1.62 - cam.z, 0);
  // Victim pull (-0.08 at 0.34..0.38) and lift (0.28 at 0.52..0.78).
  const pullU = t <= THRUST ? 0 : t >= IN ? 1 : (t - THRUST) / (IN - THRUST);
  const liftU = t <= LIFT_START ? 0 : t >= LIFT_END ? 1 : (t - LIFT_START) / (LIFT_END - LIFT_START);
  const zVictim = -STAND_DIST + THRUST_PULL * pullU;
  const yLift = LIFT_HEIGHT * liftU;
  const sternum = V(0, 1.30 + yLift, zVictim);
  const belly = V(0, 1.07 + yLift, zVictim + 0.13);
  const spine = V(0, 1.07 + yLift, zVictim);
  if (t < KILL) {
    const b = sternum.clone().sub(eye);
    aim.yaw = Math.atan2(-b.x, -b.z);
    aim.pitch = Math.atan2(b.y, Math.hypot(b.x, b.z));
  }
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(aim.pitch + cam.y, aim.yaw + cam.x, 0, 'YXZ'));
  const inv = q.clone().invert();
  const f = skewerFrame();
  f.B.copy(belly).sub(eye).applyQuaternion(inv);
  f.S.copy(spine).sub(eye).applyQuaternion(inv);
  f.F.set(0, 0, 1).applyQuaternion(inv);
  f.L.set(1, 0, 0).applyQuaternion(inv);
  f.U.set(0, 1, 0).applyQuaternion(inv);
  f.scale = 1;
  return {
    f,
    toWorld: (p: THREE.Vector3) => p.clone().applyQuaternion(q).add(eye),
    dirToWorld: (d: THREE.Vector3) => d.clone().applyQuaternion(q),
  };
}

function captureSnap(f: ReturnType<typeof skewerFrame>): SlashSnap {
  const pStart = bladePose();
  skewerPose(pStart, SLASH_START, f);
  const pCoil = bladePose();
  skewerPose(pCoil, COIL_START, f);
  const dir0 = pCoil.dir.clone();
  const edge0 = pCoil.edge.clone();
  const normal = new THREE.Vector3().crossVectors(edge0, dir0).normalize();
  const origin = pStart.guard.clone();
  const toB = f.B.clone().sub(origin);
  return { origin, dir0, edge0, normal, a0: Math.atan2(toB.dot(edge0), toB.dot(dir0)) };
}

describe('skewer and lift: blade geometry', () => {
  it('wind-up stops 10 cm short of belly, thrust meets belly at 0.38, blade stays on belly through 1.00, and leaves sideways never back', () => {
    const out = bladePose();
    const aim = { yaw: 0, pitch: 0 };

    // Wind-up hold (0.295..0.34): point 10 cm in front of his belly along the thrust line.
    const wWind = worldAt(WIND, aim);
    skewerPose(out, WIND, wWind.f);
    expect(tip(out).distanceTo(wWind.f.B)).toBeCloseTo(WIND_GAP, 4);
    expect(out.edge.x).toBeGreaterThan(0.95);
    expect(clipAt(out, wWind.f)).toBeNull();

    // Entry (0.38): point lands directly on his belly skin.
    const wIn = worldAt(IN, aim);
    skewerPose(out, IN, wIn.f);
    expect(tip(out).distanceTo(wIn.f.B)).toBeLessThan(0.002);

    // Impaled through dip, lift, hold, coil (0.40..1.00): blade line stays within 2 cm (exact) of belly, guard stays in front of skin.
    for (let t = 0.40; t <= SLASH_START + 1e-9; t += 0.01) {
      const w = worldAt(t, aim);
      skewerPose(out, t, w.f);
      const toB = w.f.B.clone().sub(out.guard);
      const along = toB.dot(out.dir);
      const perp = toB.clone().addScaledVector(out.dir, -along).length();
      expect(perp, `blade off belly at ${t.toFixed(2)}`).toBeLessThan(0.02);
      expect(along, `guard past belly at ${t.toFixed(2)}`).toBeGreaterThan(0.10);
      expect(along, `tip short of belly at ${t.toFixed(2)}`).toBeLessThan(TIP_ALONG);
      const s = clipAt(out, w.f);
      expect(s, `clip missing at ${t.toFixed(2)}`).not.toBeNull();
      expect(s!).toBeLessThan(TIP_ALONG);
    }

    // Sideways rip out (1.00..1.08): guard travels >= 0.30 m sideways (+X) and <= 0.12 m toward player (+Z), edge leads <= 15 deg.
    const wStart = worldAt(SLASH_START, aim);
    const snap = captureSnap(wStart.f);
    skewerPose(out, SLASH_START, wStart.f, snap);
    const gStart = wStart.toWorld(out.guard);
    let worstLead = 0;
    let prevMono = wStart.toWorld(mono(out));
    const dt = 1 / 240;
    for (let t = SLASH_START + dt; t <= SLASH_END + 1e-9; t += dt) {
      const w = worldAt(t, aim);
      skewerPose(out, t, w.f, snap);
      const curMono = w.toWorld(mono(out));
      const v = curMono.clone().sub(prevMono);
      if (v.length() / dt > 0.5) {
        worstLead = Math.max(worstLead, deg(v.normalize().angleTo(w.dirToWorld(out.edge))));
      }
      prevMono = curMono;
    }
    const wEnd = worldAt(SLASH_END, aim);
    skewerPose(out, SLASH_END, wEnd.f, snap);
    const gEnd = wEnd.toWorld(out.guard);
    const delta = gEnd.clone().sub(gStart);
    expect(delta.x).toBeGreaterThanOrEqual(0.30); // sideways to screen right (through his left flank)
    expect(delta.z).toBeLessThanOrEqual(0.12); // never pulled back toward player
    expect(delta.x).toBeGreaterThan(Math.abs(delta.z) * 3);
    expect(worstLead).toBeLessThanOrEqual(15);
    expect(clipAt(out, wEnd.f)).toBeNull();
  });

  it('elliptical-cylinder skin clip covers the entire impaled span and unclips once past his flank', () => {
    const out = bladePose();
    const aim = { yaw: 0, pitch: 0 };
    for (const t of [0.39, 0.42, 0.52, 0.78, 0.92, 1.00]) {
      const w = worldAt(t, aim);
      skewerPose(out, t, w.f);
      const s = clipAt(out, w.f);
      expect(s, `at ${t}`).not.toBeNull();
      expect(s!).toBeGreaterThan(0.15);
      expect(s!).toBeLessThan(TIP_ALONG);
    }
    const wStart = worldAt(SLASH_START, aim);
    const snap = captureSnap(wStart.f);
    const wEnd = worldAt(SLASH_END, aim);
    skewerPose(out, SLASH_END, wEnd.f, snap);
    expect(clipAt(out, wEnd.f)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Real arms & katana: armCheck across Trooper, Warden, Sniper
// ---------------------------------------------------------------------------------------------

describe('skewer and lift on the real arms (K8, K9)', () => {
  let hands: ExecHands;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    const material = new THREE.MeshStandardMaterial();
    const kit = new Kit({
      hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);
    hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, V(0.75, -0.7, 0.1), V(-0.55, -0.85, 0.1));
  });
  afterAll(() => vi.unstubAllGlobals());

  it('passes armCheck with zero items over limits on Trooper, Warden, and Sniper', () => {
    for (const id of ['trooper', 'warden', 'sniper'] as const) {
      const report = armCheck(skewer, 'stand', { type: id });
      expect(report.over, `${id}: ${report.over.join('; ')}`).toEqual([]);
      expect(report.roll, `${id} roll`).toBeLessThanOrEqual(5);
      expect(report.cuts).toHaveLength(2);
      expect(report.cuts[0]!.lead, `${id} thrust lead`).toBeLessThanOrEqual(15);
      expect(report.cuts[1]!.lead, `${id} slash lead`).toBeLessThanOrEqual(15);
    }
  });

  it('keeps both palms on the hilt sockets (gripRturn, gripLturn) within 1 mm and within reach', () => {
    const out = bladePose();
    const w = worldAt(LIFT_END, { yaw: 0, pitch: 0 });
    skewerPose(out, LIFT_END, w.f);
    hands.own(true);
    hands.setProp('katana', 'R', true);
    poseKatana(hands, out.guard, out.dir, out.edge, 'two', TURN);
    hands.solve(0);
    expect(hands.propSocket('katana')).toBe('gripRturn');
    const s = hands.prop('katana').sockets.gripLturn!;
    s.updateWorldMatrix(true, false);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    s.matrixWorld.decompose(p, q, sc);
    const palmL = palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3());
    expect(palmL.distanceTo(palmOf(p, q, new THREE.Vector3()))).toBeLessThan(0.001);
    const palmR = palmOf(hands.R.position, hands.R.quaternion, new THREE.Vector3());
    expect(palmL.distanceTo(palmR)).toBeGreaterThan(0.13);
    expect(palmL.distanceTo(palmR)).toBeLessThan(0.17);
    expect(palmR.length()).toBeLessThan(REACH);
    expect(inView(hands.endR.clone(), Math.tan(rad(39)), 1.6)).toBe(false);
    expect(inView(hands.endL.clone(), Math.tan(rad(39)), 1.6)).toBe(false);
    // Keep wristFrame import verified in unit test helpers.
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    wristFrame(V(-0.24, -0.5, -0.3), V(0.3, 0.2, -0.9), V(0.2, 0.9, -0.3), wp, wq);
    expect(wp.y).toBeLessThan(-0.4);
  });
});

// ---------------------------------------------------------------------------------------------
// The hooks (steel vs energy blade)
// ---------------------------------------------------------------------------------------------

function fakeApi(energy = false) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -STAND_DIST);
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(78, 1.6);
  const look = (pitch: number, yaw: number, y: number): void => {
    camera.position.set(0, y, 0);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  };
  look(-0.2, 0, 1.62);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const L = { position: new THREE.Vector3(-0.24, -0.5, -0.3), quaternion: new THREE.Quaternion() };
  const calls: string[] = [];
  const poses: { t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; grip: string; turn?: { R?: boolean; L?: boolean } }[] = [];
  const grip = (z: number): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.position.set(0, 0, z);
    return o;
  };
  const sockets = { gripRturn: grip(0), gripLturn: grip(0.15) };
  let now = 0;
  const enemy = { alive: true, yaw: 0 };
  const api = {
    energy, body: 'stand', enemy,
    char: { rig, root, bones } as unknown as CharacterInstance,
    ctx: {
      audio: { play: (id: string) => calls.push(`sound:${id}`) },
      gore: {
        wound: () => calls.push('gore:wound'),
        tearOpen: (_c: unknown, a: THREE.Vector3, b: THREE.Vector3, d: DamageInfo) => calls.push(`tearOpen:${a.distanceTo(b).toFixed(2)}:${!!d.vaporize}`),
      },
      fx: {
        sparks: (_p: unknown, _d: unknown, n: number) => calls.push(`sparks:${n}`),
        bloodHit: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodHit:${n}`),
        bloodSpray: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodSpray:${n}`),
        bloodDrip: () => calls.push('bloodDrip'),
        bloodJet: (_p: unknown, _d: unknown, n: number) => calls.push(`bloodJet:${n}`),
      },
    },
    point: (_p: string, out: THREE.Vector3) => out.set(0, 1.07, -STAND_DIST + 0.13),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(enemy.yaw, d, out),
    hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
    prop: () => ({ sockets }),
    tear: (a: string, b: string) => calls.push(`tear:${a}:${b}`),
    flick: (m: number) => calls.push(`flick:${m}`),
    katana: {
      pose: (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: string, turn?: { R?: boolean; L?: boolean }) => {
        poses.push({ t: now, guard: guard.clone(), dir: dir.clone(), edge: edge.clone(), grip, turn });
        R.position.copy(guard);
      },
      clip: (m: number | null) => calls.push(`clip:${m === null ? 'null' : 'cut'}`),
      trail: (on: boolean) => calls.push(`trail:${on}`),
      blood: (a: number) => calls.push(`blood:${a}`),
      beam: (a: number) => calls.push(`beam:${a}`),
      tip: (out: THREE.Vector3) => out.set(0, 1, -1),
    },
  } as unknown as SceneApi;
  const frame = (t: number): void => {
    now = t;
    skewer.hooks!.frame!(api, t, 1 / 60);
  };
  return { api, enemy, calls, poses, frame, look };
}

describe('skewer and lift: the hooks', () => {
  it('clips the blade at his skin while impaled (0.38..1.05) and clears clip on exit and end', () => {
    const f = fakeApi(false);
    skewer.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (let t = SHOW; t < IN - 0.005; t += 1 / 120) f.frame(t);
    expect(f.calls.every(c => c === 'clip:null')).toBe(true);
    f.calls.length = 0;
    for (let t = IN + 0.01; t <= SLASH_START; t += 1 / 60) f.frame(t);
    expect(f.calls.every(c => c === 'clip:cut')).toBe(true);
    f.calls.length = 0;
    f.frame(SLASH_END);
    expect(f.calls).toEqual(['clip:null']);
    f.calls.length = 0;
    skewer.hooks!.end!(f.api, false);
    expect(f.calls).toEqual(['clip:null', 'trail:false']);
  });

  it('steel hooks emit blood, wound, tearOpen (vaporize=false), wet sounds, and bloody blade', () => {
    const f = fakeApi(false);
    skewer.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['skewer:impale', 'skewer:slosh', 'skewer:drip', 'skewer:liftBlood', 'skewer:trailOn', 'skewer:tear', 'skewer:trailOff', 'skewer:splat']) {
      skewer.hooks!.cue!(f.api, name);
    }
    skewer.hooks!.killed!(f.api);
    expect(f.calls).toContain('gore:wound');
    expect(f.calls).toContain('bloodHit:1.2');
    expect(f.calls).toContain('bloodSpray:0.8');
    expect(f.calls).toContain('bloodDrip');
    expect(f.calls).toContain('bloodJet:1.8');
    expect(f.calls.some(c => c.startsWith('tearOpen:') && c.endsWith(':false'))).toBe(true);
    expect(f.calls).toContain('sound:flesh_tear');
    expect(f.calls).toContain('sound:organ_splat');
    expect(f.calls).toContain('blood:1');
  });

  it('energy blade hooks emit sparks, plasma, and cauterized tearOpen with zero blood or wet audio (K20)', () => {
    const f = fakeApi(true);
    skewer.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const name of ['skewer:impale', 'skewer:slosh', 'skewer:drip', 'skewer:liftBlood', 'skewer:trailOn', 'skewer:tear', 'skewer:trailOff', 'skewer:splat']) {
      skewer.hooks!.cue!(f.api, name);
    }
    for (const name of [SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) {
      skewer.hooks!.cue!(f.api, name);
    }
    expect(f.calls).toContain('sparks:16');
    expect(f.calls).toContain('sparks:22');
    expect(f.calls).toContain('sound:lance_plasma');
    expect(f.calls).toContain('beam:0');
    expect(f.calls.some(c => c.startsWith('tearOpen:') && c.endsWith(':true'))).toBe(true);
    expect(f.calls.some(c => c.startsWith('bloodHit') || c.startsWith('bloodSpray') || c.startsWith('bloodDrip') || c.startsWith('bloodJet') || c === 'blood:1' || c === 'gore:wound' || c === 'sound:exec_knife_stab' || c === 'sound:sword_flesh' || c === 'sound:flesh_slosh' || c === 'sound:flesh_tear' || c === 'sound:gib_squelch' || c === 'sound:blood_spill' || c === 'sound:organ_splat' || c === 'sound:blood_drip')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Whole scene on the real EnemyManager, Outpost and damage model
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(),
    update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn() } as unknown as CharacterInstance;
}

function game(energy: boolean) {
  const tears: { a: THREE.Vector3; b: THREE.Vector3; d: DamageInfo }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(),
    slice: vi.fn(),
    tearOpen: vi.fn((_c: unknown, a: THREE.Vector3, b: THREE.Vector3, d: DamageInfo) => { tears.push({ a: a.clone(), b: b.clone(), d }); }),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true), flickLine: vi.fn(),
  };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const record = (name: string) => new Proxy({}, { get: (_t, call) => (...a: unknown[]) => { log.push({ what: `${name}.${String(call)}(${a.filter(x => typeof x !== 'object').join(',')})`, t: ctx.time.playerElapsed - started }); } });
  (ctx as { fx: unknown }).fx = record('fx');
  (ctx as { camera: unknown }).camera = record('camera');
  const player = {
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const props: string[] = [];
  const katana: string[] = [];
  let shown = false;
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripRturn: socketStub, gripLturn: socketStub }, parts: {} };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean, socket?: string) => {
      if (id === 'katana' && show !== shown) props.push(`${id}:${hand}:${show}:${socket ?? ''}`);
      if (id === 'katana') shown = show;
    },
    placeProp: vi.fn(), gripTarget: vi.fn(), setHand: vi.fn(), solve: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : undefined),
    setKatana: (o: { energy: boolean }) => katana.push(`energy:${o.energy}`),
    clipBlade: (m: number | null) => { if (m !== null) katana.push('clip'); },
    trail: (on: boolean) => katana.push(`trail:${on}`),
    bladeBlood: (a: number) => katana.push(`blood:${a}`),
    beam: (a: number) => katana.push(`beam:${a}`),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = { current: 'sword', fitted: new Set(energy ? ['swordEnergy'] : []), setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = () => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.injuries.condition = 'mortal';
    s.injuries.mortalUntil = Infinity;
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaSkewer');
  };
  return { ctx, o, x, player, hands, props, katana, log, tears, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('skewer and lift on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const energy of [false, true]) {
    it(`${energy ? 'energy blade' : 'steel'}: one kill at 1.04 with tearOpen (one piece, no slice), no slow motion, untouchable, free at 1.95`, () => {
      const g = game(energy);
      const s = g.man();
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaSkewer');
      for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);
      expect(kills).toHaveLength(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaSkewer');
      expect(kills[0]!.k.damage.force).toBe(15);
      // One piece: no slice, one tearOpen >= 0.28 m.
      expect(g.gore.slice).not.toHaveBeenCalled();
      expect(g.tears).toHaveLength(1);
      expect(g.tears[0]!.a.distanceTo(g.tears[0]!.b)).toBeGreaterThanOrEqual(0.28);
      expect(g.tears[0]!.d.vaporize === true).toBe(energy);
      // Katana shown at 0.18 with gripRturn, hidden during shake.
      expect(g.props).toEqual(['katana:R:true:gripRturn', 'katana:R:false:']);
      expect(g.katana).toContain(`energy:${energy}`);
      expect(g.katana).toContain('trail:true');
      expect(g.katana[g.katana.length - 1]).toBe('trail:false');
      if (energy) {
        expect(g.katana).not.toContain('blood:1');
        expect(g.katana).toContain('beam:0');
        expect(g.log.some(l => ['exec_knife_stab', 'sword_flesh', 'flesh_slosh', 'flesh_tear', 'gib_squelch', 'blood_spill', 'organ_splat', 'blood_drip', 'katana_flick'].includes(l.what) || l.what.startsWith('fx.blood'))).toBe(false);
      } else {
        expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
        expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
        expect(g.log.some(l => l.what.startsWith('fx.sparks'))).toBe(false);
      }
      expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
      expect(ends).toHaveLength(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }
});

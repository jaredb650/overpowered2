/**
 * The knife execution (stage C1, build plan section 6 "Stage C1: knife" and "All scenes"): its times, the Shiv's numbers
 * against the real model, zero roll/twist about the blade, dynamic blade shortening to the exact guard-to-chest gap, the
 * collar grab and 15 cm shove, victim toe-lift and second jerk, blood cues, and the whole scene on the real Outpost and
 * damage model.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { alignStabFrame } from '../../../../gore/stabHole';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { knifeDef } from '../../../../weapons/viewmodels/models/knife';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type HandKey, type SceneApi, type V3 } from '../scene';
import knife, {
  BLADE_IN_WRIST, BLADE_LEN, CLEAR, DRAW, GAP_OUT, GAP_THRUST, GAP_WIND, GAP_WRENCH, GRAB, GRIP, GUARD_IN_WRIST, GUARD_Z,
  HOLD_END, KILL, LENGTH, LIFT_HOLD, LIFT_THRUST, RIPOUT, SHOVE_DIST, STAB_OFF, THRUST, TIP_IN_WRIST, TIP_Z, WINDUP,
  WINDUP_APEX, WRENCH, YANK, clipBlade, guardGap, held, restoreBlade,
} from './knife';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

function wristOf(k: { at: HandKey['at']; palm: V3; fingers: V3 }): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(v((k.at as { view: V3 }).view), v(k.palm), v(k.fingers), p, q);
  return { p, q };
}

const GRIP_Q = (() => {
  const z = v(GRIP.fingers).negate().normalize();
  const x = v(GRIP.side);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();
const knifeOf = (wrist: THREE.Quaternion): THREE.Quaternion => wrist.clone().multiply(GRIP_Q.clone().invert());
const bladeOf = (q: THREE.Quaternion): THREE.Vector3 => BLADE_IN_WRIST.clone().applyQuaternion(q);

describe('the knife scene: its numbers', () => {
  it('is the registry\'s knife, real, for stand and kneel (covers cower and panic)', () => {
    expect(SCENES.find(s => s.id === 'knife')).toBe(knife);
    expect(knife.placeholder).toBeFalsy();
    expect(knife.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(knife, sounds)).toEqual([]);
  });

  it('timings: grab -> coiled wind-up -> 0.10 s explosive thrust -> 0.20 s hold/wrench -> 0.14 s rip-out -> shove/kill -> clean exit', () => {
    expect(knife.length).toBeCloseTo(LENGTH, 6);
    expect(LENGTH).toBeGreaterThanOrEqual(1.25);
    expect(LENGTH).toBeLessThanOrEqual(1.4);
    expect(WINDUP - WINDUP_APEX).toBeCloseTo(0.03, 6);
    expect(THRUST - WINDUP).toBeCloseTo(0.1, 6);
    expect(HOLD_END - THRUST).toBeCloseTo(0.2, 6);
    expect(RIPOUT - HOLD_END).toBeCloseTo(0.14, 6);
    expect(knife.killAt).toBeCloseTo(KILL, 6);
    expect(knife.drawAt).toBeCloseTo(DRAW, 6);
    expect(knife.tail ?? 0).toBe(0);
    // Big Far Cry wind-up travel (28..38 cm loaded up before the strike).
    const strikeTravel = GAP_WIND - GAP_THRUST;
    expect(strikeTravel).toBeGreaterThanOrEqual(0.28);
    expect(strikeTravel).toBeLessThanOrEqual(0.38);
    // Forceful rip-out extraction travel.
    expect(GAP_OUT - GAP_WRENCH).toBeGreaterThanOrEqual(0.25);
  });

  it('left hand clamps jaw/neck-collar at GRAB, tilts head back to expose throat, and shoves limp body at KILL', () => {
    const on = knife.left.filter(k => 'on' in k.at);
    expect(on[0]!.t).toBeCloseTo(GRAB, 6);
    expect((on[0]!.at as { on: string }).on).toBe('collar');
    expect(on[0]!.pose).toBe(HANDS.foregrip);
    expect(SHOVE_DIST).toBeGreaterThanOrEqual(0.15);
    const atGrab = knife.victim.find(k => Math.abs(k.t - GRAB) < 1e-9)!;
    const atThrust = knife.victim.find(k => Math.abs(k.t - THRUST) < 1e-9)!;
    const atWrench = knife.victim.find(k => Math.abs(k.t - WRENCH) < 1e-9)!;
    // Head tilted sharply back to expose throat/under-chin.
    expect(atGrab.shape.head).toBeLessThan(-0.25);
    expect(atThrust.shape.head).toBeLessThan(-0.4);
    expect(atThrust.lift).toBeCloseTo(LIFT_THRUST, 6);
    expect(atWrench.lift).toBeCloseTo(LIFT_HOLD, 6);
    expect(atThrust.pull).toBeCloseTo(YANK, 6);
  });

  it('the Shiv is in the right hand in hammer grip for the whole scene (K1, S6)', () => {
    expect(knife.props).toEqual([{ t: 0.01, prop: 'knife', hand: 'R', show: true }]);
    for (const k of knife.right) expect(k.pose).toBe(HANDS.hilt);
  });

  it('layered sounds, trauma, and arterial blood bursts fire at thrust, wrench, and violent rip-out (S16)', () => {
    const has = (t: number, f: (c: Cue) => boolean): boolean => knife.cues.some(c => Math.abs(c.t - t) < 1e-9 && f(c));
    expect(has(GRAB, c => 'sound' in c && c.sound === 'gear_rustle')).toBe(true);
    expect(has(WINDUP, c => 'sound' in c && c.sound === 'knife_swing')).toBe(true);
    expect(has(THRUST, c => 'sound' in c && c.sound === 'exec_knife_stab')).toBe(true);
    expect(has(THRUST, c => 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(has(THRUST, c => 'sound' in c && c.sound === 'exec_stab_grunt')).toBe(true);
    expect(has(THRUST, c => 'sound' in c && c.sound === 'blood_spray_short')).toBe(true);
    expect(has(THRUST, c => 'sound' in c && c.sound === 'vox_choke')).toBe(true);
    expect(has(THRUST, c => 'shake' in c && c.shake >= 0.35)).toBe(true);
    expect(has(THRUST, c => 'blood' in c && c.blood === 'chin')).toBe(true);
    expect(has(THRUST, c => 'mark' in c && c.mark === 'collar' && c.type === 'slash')).toBe(true);
    expect(has(WRENCH, c => 'sound' in c && c.sound === 'exec_knife_twist')).toBe(true);
    expect(has(HOLD_END + 0.02, c => 'sound' in c && c.sound === 'exec_knife_rip')).toBe(true);
    expect(has(HOLD_END + 0.02, c => 'sound' in c && c.sound === 'exec_bleed_gush')).toBe(true);
    expect(has(HOLD_END + 0.02, c => 'blood' in c && c.blood === 'chin')).toBe(true);
  });

  it('the kill is a fatal neck/collar slash throwing him back and aside cleanly into ragdoll', () => {
    const k = knife.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.gib).toBeFalsy();
    expect(k.fling?.speed).toBeGreaterThan(2.5);
  });

  it('contact measurement targets under-chin entry with the knife muzzle socket right after thrust (K2)', () => {
    expect(knife.contact).toEqual({ t: THRUST + 0.016, at: 'chin', off: STAB_OFF, prop: 'knife', socket: 'muzzle' });
  });

  it('under-chin knife wound long axis is rotated 90 degrees from its prior direction, keeping position and size', () => {
    // Reference long axis from before the 90-degree rotation (stab.edge omitted -> edgeOf projected world up onto dir [0, 0.48, -0.88]).
    const PRIOR_LONG_AXIS = new THREE.Vector3(0, 0.8778955729, 0.4788521307).normalize();
    const cue = knife.cues.find(c => Math.abs(c.t - THRUST) < 1e-9 && 'mark' in c && c.mark === 'collar');
    expect(cue && 'mark' in cue && cue.stab).toBeTruthy();
    if (!cue || !('mark' in cue) || !cue.stab) return;
    // Exact same position and blade size.
    expect(cue.entry).toEqual({ at: 'chin', off: STAB_OFF });
    expect(cue.stab.blade).toBe('knife');
    expect(cue.stab.through).toBe(false);
    expect(cue.stab.snap).toBe(true);
    expect(cue.stab.edge).toBeDefined();
    const stabDir = v(cue.dir ?? [0, 0, -1]).normalize();
    const edgePref = v(cue.stab.edge!).normalize();
    const outDir = new THREE.Vector3();
    const longAxis = new THREE.Vector3();
    alignStabFrame(stabDir, edgePref, outDir, longAxis);
    const angleDeg = deg(longAxis.angleTo(PRIOR_LONG_AXIS));
    expect(Math.abs(angleDeg - 90)).toBeLessThan(10);
  });
});

describe('the knife scene: the Shiv model and blade clipping (K1, K2)', () => {
  let model: Model;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    const material = new THREE.MeshStandardMaterial();
    const kit = new Kit({
      hard: material, glass: material, decal: material,
      decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);
    model = knifeDef(kit).model;
    model.root.position.set(0, 0, 0);
    model.root.quaternion.identity();
    model.root.updateMatrixWorld(true);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('the scene\'s grip, guard and tip numbers match the real Shiv model sockets', () => {
    const grip = model.sockets.gripR!;
    const muzzle = new THREE.Vector3().setFromMatrixPosition(model.sockets.muzzle!.matrixWorld);
    expect(muzzle.z).toBeCloseTo(TIP_Z, 4);
    const tipInWrist = muzzle.clone().applyMatrix4(grip.matrixWorld.clone().invert());
    expect(tipInWrist.distanceTo(TIP_IN_WRIST)).toBeLessThan(0.0005);
    const guardInWrist = new THREE.Vector3(0, 0, GUARD_Z).applyMatrix4(grip.matrixWorld.clone().invert());
    expect(guardInWrist.distanceTo(GUARD_IN_WRIST)).toBeLessThan(0.0005);
    const q = new THREE.Quaternion().setFromRotationMatrix(grip.matrixWorld);
    const blade = new THREE.Vector3(0, 0, -1).applyQuaternion(q.invert());
    expect(deg(blade.angleTo(BLADE_IN_WRIST))).toBeLessThan(0.05);
  });

  it('clipBlade shortens only blade vertices to cutZ, updates muzzle socket, and restoreBlade puts everything back', () => {
    const mesh = model.root.children.find(c => (c as THREE.Mesh).isMesh) as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const orig = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) orig[i] = pos.getZ(i);

    const cutZ = GUARD_Z - 0.025;
    clipBlade(model, cutZ);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(cutZ, 6);
    let minZ = Infinity;
    let movedGuard = 0;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      minZ = Math.min(minZ, z);
      if (orig[i]! >= -0.0616 && Math.abs(z - orig[i]!) > 1e-6) movedGuard++;
    }
    expect(minZ).toBeGreaterThanOrEqual(cutZ - 1e-6);
    expect(movedGuard).toBe(0);

    restoreBlade(model);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 6);
    for (let i = 0; i < pos.count; i++) expect(pos.getZ(i)).toBeCloseTo(orig[i]!, 6);
  });
});

describe('the knife scene: zero roll or twist about the blade (K1, S6)', () => {
  const right = knife.right;

  it('every key turns about one fixed axis strictly across the blade', () => {
    const kq = (k: HandKey): THREE.Quaternion => knifeOf(wristOf(k).q);
    const first = kq(right[0]!);
    let axis: THREE.Vector3 | null = null;
    for (const k of right) {
      expect('view' in k.at).toBe(true);
      const d = kq(k).multiply(first.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
      if (angle < 1e-6) continue;
      const a = new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(Math.sign(d.w) || 1);
      if (axis) expect(Math.abs(a.dot(axis))).toBeGreaterThan(1 - 1e-9);
      axis ??= a;
      expect(Math.abs(bladeOf(wristOf(k).q).dot(a))).toBeLessThan(1e-6);
    }
    expect(axis).not.toBeNull();
  });

  it('blended as the core blends, accumulated twist about the blade stays under 0.5 degrees', () => {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const last = new THREE.Quaternion();
    let sum = 0, worst = 0, started = false;
    for (let i = 1; i < right.length; i++) {
      const a = right[i - 1]!, b = right[i]!;
      for (let s = 0; s <= 20; s++) {
        const u = s / 20;
        const at = v((a.at as { view: V3 }).view).lerp(v((b.at as { view: V3 }).view), u);
        wristFrame(at, v(a.palm).lerp(v(b.palm), u).normalize(), v(a.fingers).lerp(v(b.fingers), u).normalize(), p, q);
        if (started) {
          const d = last.clone().invert().premultiply(q);
          const bl = bladeOf(q);
          sum += 2 * Math.atan2(d.x * bl.x + d.y * bl.y + d.z * bl.z, d.w);
          worst = Math.max(worst, Math.abs(deg(sum)));
        }
        started = true;
        last.copy(q);
      }
    }
    expect(worst).toBeLessThan(0.5);
  });

  it('starts and ends low out of shot by drawAt', () => {
    const y = (k: HandKey): number => (k.at as { view: V3 }).view[1];
    expect(y(right[0]!)).toBeLessThan(-0.4);
    expect(y(right[right.length - 1]!)).toBeLessThan(-0.4);
    expect(right[right.length - 1]!.t).toBeLessThanOrEqual(knife.drawAt);
  });
});

function fakeApi(camPitch: number) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -0.5);
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(80, 1.6);
  camera.position.set(0, 1.6, 0);
  camera.rotation.x = camPitch;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
  viewCamera.updateMatrixWorld(true);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const L = { position: new THREE.Vector3(-0.08, 0.0, -0.35), quaternion: new THREE.Quaternion() };
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, TIP_Z);
  const prop = { root: new THREE.Group(), sockets: { muzzle }, parts: {} } as unknown as Model;
  const char = { rig, root, bones } as unknown as CharacterInstance;
  const api = {
    ctx: { render: { camera, viewCamera } },
    enemy: { alive: true, yaw: 0 }, char, body: 'stand',
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
    prop: () => prop,
  } as unknown as SceneApi;
  const keyR = (t: number) => {
    const keys = knife.right;
    let i = keys.length - 1;
    while (i > 0 && keys[i]!.t > t) i--;
    const w = wristOf(keys[i]!);
    R.position.copy(w.p);
    R.quaternion.copy(w.q);
  };
  return { api, R, L, camera, char, muzzle, keyR };
}

describe('the knife scene: the frame hook (K2, K4)', () => {
  it('holds the knife from wind-up through rip-out, and clips blade length to exact under-chin gap', () => {
    expect(held(0.18)).toBe(0);
    expect(held(WINDUP)).toBe(1);
    expect(held(THRUST)).toBe(1);
    expect(held(WRENCH)).toBe(1);
    expect(held(RIPOUT)).toBe(1);
    expect(held(RIPOUT + 0.2)).toBe(0);
    expect(guardGap(WINDUP)).toBeCloseTo(GAP_WIND, 6);
    expect(guardGap(THRUST)).toBeCloseTo(GAP_THRUST, 6);
    expect(guardGap(WRENCH)).toBeCloseTo(GAP_WRENCH, 6);
    expect(guardGap(RIPOUT)).toBeCloseTo(GAP_OUT, 6);

    for (const pitch of [-0.15, -0.45, -0.75]) {
      const f = fakeApi(pitch);
      knife.hooks!.begin!(f.api);
      for (const t of [THRUST, THRUST + 0.016, WRENCH, HOLD_END]) {
        f.keyR(t);
        knife.hooks!.frame!(f.api, t, 1 / 60);
        const guardV = GUARD_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position);
        const bladeV = bladeOf(f.R.quaternion);
        const chinV = f.api.toView(victimPoint(f.char, 'chin', STAB_OFF, new THREE.Vector3()), new THREE.Vector3());
        const gap = chinV.clone().sub(guardV).dot(bladeV);
        const shownLen = GUARD_Z - f.muzzle.position.z;
        expect(Math.abs(shownLen - gap)).toBeLessThan(0.002);
        expect(shownLen).toBeLessThanOrEqual(BLADE_LEN + 1e-6);
        // The shortened tip lands right on his under-chin entry point (< 1 mm).
        const tipV = guardV.clone().addScaledVector(bladeV, shownLen);
        expect(tipV.distanceTo(chinV)).toBeLessThan(0.001);
      }
      // At rip-out and end, blade is back to full length.
      f.keyR(RIPOUT);
      knife.hooks!.frame!(f.api, RIPOUT, 1 / 60);
      expect(f.muzzle.position.z).toBeCloseTo(TIP_Z, 5);
      knife.hooks!.end!(f.api, false);
      expect(f.muzzle.position.z).toBeCloseTo(TIP_Z, 5);
    }
  });

  it('drives the left palm forward and aside to shove his limp body at KILL (K4)', () => {
    const f = fakeApi(-0.2);
    knife.hooks!.begin!(f.api);
    wristFrame(new THREE.Vector3(-0.08, 0.02, -0.35), new THREE.Vector3(0.6, 0, -0.8), new THREE.Vector3(0.2, 0.8, -0.56), f.L.position, f.L.quaternion);
    const before = palmOf(f.L.position, f.L.quaternion, new THREE.Vector3());
    knife.hooks!.frame!(f.api, RIPOUT, 1 / 60);
    knife.hooks!.frame!(f.api, KILL + 0.04, 1 / 60);
    const after = palmOf(f.L.position, f.L.quaternion, new THREE.Vector3());
    expect(before.z - after.z).toBeCloseTo(SHOVE_DIST, 4);
  });

  it('runs cleanly with a stand-in hands layer that has no prop', () => {
    const f = fakeApi(-0.2);
    (f.api as unknown as { prop: () => undefined }).prop = () => undefined;
    expect(() => {
      knife.hooks!.begin!(f.api);
      f.keyR(THRUST);
      knife.hooks!.frame!(f.api, THRUST, 1 / 60);
      knife.hooks!.end!(f.api, false);
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// The whole scene once, on the real EnemyManager, Outpost and damage model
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

function game() {
  const flings: THREE.Vector3[] = [];
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn((_c: unknown, imp: THREE.Vector3) => { flings.push(imp.clone()); return true; }), giveBack: vi.fn(() => true) };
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
  const bloods: number[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  (ctx as { fx: unknown }).fx = { ...(ctx.fx as object), sparks: vi.fn(), ring: vi.fn(), bloodHit: vi.fn(() => { bloods.push(ctx.time.playerElapsed - started); }) };
  (ctx as { camera: unknown }).camera = new Proxy({}, { get: (_t, name) => (...a: number[]) => { log.push({ what: `camera.${String(name)}(${a.join(',')})`, t: ctx.time.playerElapsed - started }); } });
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
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean) => { props.push(`${id}:${hand}:${show}`); },
    setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(), arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = { current: 'knife', setHolstered: vi.fn(), meleeHold: null as unknown };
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
  const man = (surrendered: boolean) => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'knife');
  };
  return { ctx, o, x, player, hands, props, log, bloods, flings, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the knife scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: one slash kill by execute_knife at KILL, blood & sounds at thrust and rip-out, fling on kill, free at LENGTH (S1, S12, S16, S17)`, () => {
      const g = game();
      const s = g.man(surrendered);
      const spurts: number[] = [];
      g.ctx.fx.bloodStab = () => spurts.push(g.now());
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('knife');
      g.frame();
      expect(g.props).toEqual(['knife:R:true']);
      for (let i = 0; i < Math.round((LENGTH + 0.45) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_knife');
      expect(d.type).toBe('slash');
      expect(d.region).toBe('chest');
      expect(g.flings.length).toBe(1);
      expect(g.flings[0]!.y).toBeGreaterThan(0);
      // One spurt at entry and one as the tip leaves. No extra pulse on the wrench.
      expect(guardGap(CLEAR)).toBeCloseTo(BLADE_LEN, 6);
      expect(spurts).toHaveLength(2);
      expect(Math.abs(spurts[1]! - CLEAR)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(spurts[0]! - THRUST)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(g.bloods.some(t => Math.abs(t - THRUST) <= 1 / 60 + 1e-6)).toBe(true);
      expect(g.bloods.some(t => Math.abs(t - (HOLD_END + 0.02)) <= 1 / 60 + 1e-6)).toBe(true);
      // Sounds within a frame of their keyed times (S16).
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(at('gear_rustle')).toBeGreaterThanOrEqual(GRAB - 1e-6);
      expect(at('gear_rustle')).toBeLessThan(GRAB + 1 / 60 + 1e-6);
      expect(at('knife_swing')).toBeGreaterThanOrEqual(WINDUP - 1e-6);
      expect(at('knife_swing')).toBeLessThan(WINDUP + 1 / 60 + 1e-6);
      expect(at('exec_knife_stab')).toBeGreaterThanOrEqual(THRUST - 1e-6);
      expect(at('exec_knife_stab')).toBeLessThan(THRUST + 1 / 60 + 1e-6);
      expect(Math.abs(at('armor_plate_off') - THRUST)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(at('bone_crack')).toBeGreaterThanOrEqual(THRUST - 1e-6);
      expect(at('bone_crack')).toBeLessThan(THRUST + 1 / 60 + 1e-6);
      expect(at('vox_choke')).toBeGreaterThanOrEqual(THRUST - 1e-6);
      expect(at('vox_choke')).toBeLessThan(THRUST + 1 / 60 + 1e-6);
      expect(at('exec_knife_twist')).toBeGreaterThanOrEqual(WRENCH - 1e-6);
      expect(at('exec_knife_twist')).toBeLessThan(WRENCH + 1 / 60 + 1e-6);
      expect(at('exec_knife_rip')).toBeGreaterThanOrEqual(HOLD_END + 0.02 - 1e-6);
      expect(at('exec_knife_rip')).toBeLessThan(HOLD_END + 0.02 + 1 / 60 + 1e-6);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }
});

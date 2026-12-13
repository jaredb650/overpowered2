/**
 * The floor knife execution (stage E, build plan section 6 "Stage E: floor" and "All scenes"):
 * its contract & times, the Shiv's sockets & geometry against the real model, K2 blade clipping
 * (zero blade vertices past cutZ, hilt/guard untouched, clean restore), zero blade roll,
 * the frame hook's dynamic blade clipping through stab/hold/pull-out + post-kill left-hand stability,
 * and real Outpost runs on floored and crawling prone soldiers (E1, E3, E5, E6).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { knifeDef } from '../../../../weapons/viewmodels/models/knife';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import floorKnife, {
  APEX,
  BLADE_IN_WRIST,
  BLADE_LEN,
  DRAW,
  DROP,
  GAP_APEX,
  GAP_OUT,
  GAP_READY,
  GAP_STAB,
  GAP_TUG,
  GAP_WIND,
  GRAB,
  GRIP,
  GUARD_IN_WRIST,
  GUARD_Z,
  HOLD_END,
  KILL,
  LENGTH,
  PIN_OFF,
  PULL_CLEAR,
  PULL_TUG,
  PULLOUT,
  STAB_OFF,
  TIP_IN_WRIST,
  TIP_Z,
  WINDUP,
  clipBlade,
  guardGap,
  held,
  restoreBlade,
} from './floorKnife';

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

function buildTestKnife(): Model {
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
  const model = knifeDef(kit).model;
  model.root.position.set(0, 0, 0);
  model.root.quaternion.identity();
  model.root.updateMatrixWorld(true);
  return model;
}

describe('the floorKnife scene: its numbers', () => {
  it('is the registry\'s floorKnife, real, and targets men on the floor (E1)', () => {
    expect(SCENES.find(s => s.id === 'floorKnife')).toBe(floorKnife);
    expect(floorKnife.placeholder).toBeFalsy();
    expect(floorKnife.bodies).toEqual(['floor']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(floorKnife, sounds)).toEqual([]);
  });

  it('at most 1.3 s (1.25 s), kill at 0.48 s after a 95 ms explosive plunge, gun back from 1.10 s, drop 0.60..0.90 m (S1, E3)', () => {
    expect(floorKnife.length).toBeLessThanOrEqual(1.3);
    expect(floorKnife.length).toBeCloseTo(LENGTH, 6);
    expect(floorKnife.killAt).toBeCloseTo(KILL, 6);
    expect(floorKnife.drawAt).toBeCloseTo(DRAW, 6);
    expect(floorKnife.tail ?? 0).toBe(0);
    expect(APEX - WINDUP).toBeGreaterThanOrEqual(0.03);
    expect(APEX - WINDUP).toBeLessThanOrEqual(0.045);
    expect(KILL - APEX).toBeGreaterThanOrEqual(0.085);
    expect(KILL - APEX).toBeLessThanOrEqual(0.105);
    expect(GAP_APEX).toBeGreaterThanOrEqual(0.28);
    expect(DROP).toBeGreaterThanOrEqual(0.6);
    expect(DROP).toBeLessThanOrEqual(0.9);
    expect(floorKnife.framing.floor?.drop).toBeCloseTo(DROP, 6);
  });

  it('is still allowed on a headless floored man (and headRip/grenade are never allowed) (E6)', () => {
    const f: PickFacts = { body: 'floor', state: 'floor', headWhole: false, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper' };
    const allowed = allowedScenes(SCENES, f).map(s => s.id);
    expect(allowed).toEqual(['floorKnife']);
  });

  it('left hand clamps the back of his head from GRAB through PULL_CLEAR (bracing for the rip); Shiv is in right hand in hammer grip (E5, S6)', () => {
    const on = floorKnife.left.filter(k => 'on' in k.at);
    expect(on.map(k => k.t)).toEqual([GRAB, PULL_CLEAR]);
    for (const k of on) {
      expect((k.at as { on: string }).on).toBe('head');
      expect((k.at as { off: V3 }).off).toEqual(PIN_OFF);
    }
    expect(floorKnife.props).toEqual([{ t: 0.01, prop: 'knife', hand: 'R', show: true }]);
    for (const k of floorKnife.right) expect(k.pose).toBe(HANDS.hilt);
  });

  it('the kill is a violent base-of-skull slash at KILL followed by a violent Far Cry rip-out with camera jolt, shake and blood burst (E5, S16)', () => {
    const atKill = floorKnife.cues.filter(c => Math.abs(c.t - KILL) < 1e-9);
    const atRip = floorKnife.cues.filter(c => Math.abs(c.t - PULL_CLEAR) < 1e-9);
    const has = (list: readonly Cue[], f: (c: Cue) => boolean): boolean => list.some(f);
    expect(has(atKill, c => 'sound' in c && c.sound === 'exec_skull_puncture')).toBe(true);
    expect(has(atKill, c => 'sound' in c && c.sound === 'exec_knife_stab')).toBe(true);
    expect(has(atKill, c => 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(has(atKill, c => 'sound' in c && c.sound === 'exec_stab_grunt')).toBe(true);
    expect(has(atKill, c => 'blood' in c && c.blood === 'head')).toBe(true);
    expect(has(atKill, c => 'mark' in c && c.type === 'slash')).toBe(true);
    expect(has(atKill, c => 'shake' in c && c.shake === 0.38)).toBe(true);
    expect(has(floorKnife.cues, c => Math.abs(c.t - APEX) < 1e-9 && 'sound' in c && c.sound === 'knife_swing')).toBe(true);
    expect(has(floorKnife.cues, c => Math.abs(c.t - PULL_TUG) < 1e-9 && 'sound' in c && c.sound === 'exec_knife_twist')).toBe(true);
    expect(has(floorKnife.cues, c => Math.abs(c.t - PULL_TUG) < 1e-9 && 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(has(atRip, c => 'sound' in c && c.sound === 'exec_knife_rip')).toBe(true);
    expect(has(atRip, c => 'sound' in c && c.sound === 'exec_bleed_gush')).toBe(true);
    expect(has(atRip, c => 'blood' in c && c.blood === 'head' && (c.amount ?? 0) >= 2.0)).toBe(true);
    expect(has(atRip, c => 'kick' in c && c.kick[0] > 0.04)).toBe(true);
    expect(has(atRip, c => 'shake' in c && c.shake >= 0.25)).toBe(true);
    expect(PULLOUT - PULL_TUG).toBeLessThanOrEqual(0.1);
    expect(GAP_OUT - GAP_TUG).toBeGreaterThanOrEqual(0.3);
    const k = floorKnife.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.at).toBe('head');
    expect(k.over).toBe(50);
    expect(k.fling).toBeUndefined();
    expect(floorKnife.contact).toEqual({ t: KILL + 0.016, at: 'head', off: STAB_OFF, prop: 'knife', socket: 'muzzle' });
  });
});

describe('the floorKnife scene: the real Shiv model & K2 blade clipping (E5)', () => {
  let model: Model;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    model = buildTestKnife();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('matches the real Shiv gripR and muzzle sockets', () => {
    const grip = model.sockets.gripR!;
    const muzzle = new THREE.Vector3().setFromMatrixPosition(model.sockets.muzzle!.matrixWorld);
    expect(muzzle.z).toBeCloseTo(TIP_Z, 5);
    const tipInWrist = muzzle.clone().applyMatrix4(grip.matrixWorld.clone().invert());
    expect(tipInWrist.distanceTo(TIP_IN_WRIST)).toBeLessThan(0.0005);
    const guardInWrist = new THREE.Vector3(0, 0, GUARD_Z).applyMatrix4(grip.matrixWorld.clone().invert());
    expect(guardInWrist.distanceTo(GUARD_IN_WRIST)).toBeLessThan(0.0005);
    const q = new THREE.Quaternion().setFromRotationMatrix(grip.matrixWorld);
    const blade = new THREE.Vector3(0, 0, -1).applyQuaternion(q.invert());
    expect(deg(blade.angleTo(BLADE_IN_WRIST))).toBeLessThan(0.05);
  });

  it('clipBlade shortens only blade vertices to cutZ, moves muzzle socket, leaves guard/hilt intact, and restoreBlade restores exact originals (K2)', () => {
    const mesh = model.root.children.find(c => (c as THREE.Mesh).isMesh) as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const orig = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) orig[i] = pos.getZ(i);

    const cutZ = GUARD_Z - GAP_STAB;
    clipBlade(model, cutZ);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(cutZ, 6);
    let minZ = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z < minZ) minZ = z;
      if (orig[i]! >= -0.0617) {
        // Guard and handle vertices are untouched.
        expect(z).toBeCloseTo(orig[i]!, 6);
      } else {
        // Zero blade vertices extend past cutZ.
        expect(z).toBeGreaterThanOrEqual(cutZ - 1e-6);
      }
    }
    expect(minZ).toBeCloseTo(cutZ, 5);

    // Clamps extreme short values safely short of guard.
    clipBlade(model, 0);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(GUARD_Z - 0.004, 6);

    // Restore puts every vertex and muzzle back to full blade length.
    restoreBlade(model);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 6);
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getZ(i)).toBeCloseTo(orig[i]!, 6);
    }
  });
});

describe('the floorKnife scene: the Shiv never rolls about its blade (S6)', () => {
  const right = floorKnife.right;

  it('every right key turns only about one axis perpendicular to the blade', () => {
    const knife = (k: HandKey): THREE.Quaternion => knifeOf(wristOf(k).q);
    const first = knife(right[0]!);
    let axis: THREE.Vector3 | null = null;
    for (const k of right) {
      expect('view' in k.at).toBe(true);
      const d = knife(k).multiply(first.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
      if (angle < 1e-6) continue;
      const a = new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(Math.sign(d.w) || 1);
      if (axis) expect(Math.abs(a.dot(axis))).toBeGreaterThan(1 - 1e-9);
      axis ??= a;
      expect(Math.abs(bladeOf(wristOf(k).q).dot(a))).toBeLessThan(1e-6);
    }
    expect(axis).not.toBeNull();
  });

  it('neighbouring keys are under 25 degrees apart and core straight-line blend twist stays under 0.5 degrees', () => {
    for (let i = 1; i < right.length; i++) {
      const a = bladeOf(wristOf(right[i - 1]!).q);
      const b = bladeOf(wristOf(right[i]!).q);
      expect(deg(a.angleTo(b)), `keys ${i - 1} to ${i}`).toBeLessThan(25);
    }
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const last = new THREE.Quaternion();
    let sum = 0;
    let worst = 0;
    let started = false;
    for (let i = 1; i < right.length; i++) {
      const a = right[i - 1]!;
      const b = right[i]!;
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

  it('right hand starts and ends low out of shot by drawAt', () => {
    const y = (k: HandKey): number => (k.at as { view: V3 }).view[1];
    expect(y(right[0]!)).toBeLessThan(-0.4);
    expect(y(right[right.length - 1]!)).toBeLessThan(-0.4);
    expect(right[right.length - 1]!.t).toBeLessThanOrEqual(floorKnife.drawAt);
  });
});

describe('the floorKnife scene: the frame hook (E5, K2)', () => {
  let model: Model;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    model = buildTestKnife();
  });
  afterAll(() => vi.unstubAllGlobals());

  function fakeApi(camPitch: number) {
    const rig = rigFor(archetypeById('trooper'));
    const root = new THREE.Group();
    const bones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      bones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
    });
    root.position.set(0, 0, -0.58);
    bones[HB.hips]!.position.y = 0.16;
    bones[HB.hips]!.rotation.x = 1.4;
    root.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(80, 1.6);
    camera.position.set(0, 0.82, 0);
    camera.rotation.x = camPitch;
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
    viewCamera.updateMatrixWorld(true);
    const L = { position: new THREE.Vector3(-0.1, -0.2, -0.5), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.3, 0.1)) };
    const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const char = { rig, root, bones } as unknown as CharacterInstance;
    const api = {
      ctx: { render: { camera, viewCamera } },
      enemy: { alive: true, yaw: -1.75 }, char, body: 'floor',
      toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
      hand: (side: 'L' | 'R') => (side === 'L' ? L : R),
      prop: () => model,
    } as unknown as SceneApi;
    const keyR = (t: number): void => {
      const keys = floorKnife.right;
      let i = keys.length - 1;
      while (i > 0 && keys[i]!.t > t) i--;
      const w = wristOf(keys[i]!);
      R.position.copy(w.p);
      R.quaternion.copy(w.q);
    };
    return { api, L, R, camera, char, keyR };
  }

  it('guardGap and held follow ready -> high windup -> coiled apex -> explosive stab -> hold -> tug -> violent rip-out', () => {
    expect(guardGap(GRAB)).toBeCloseTo(GAP_READY, 6);
    expect(guardGap(WINDUP)).toBeCloseTo(GAP_WIND, 6);
    expect(guardGap(APEX)).toBeCloseTo(GAP_APEX, 6);
    expect(guardGap(KILL)).toBeCloseTo(GAP_STAB, 6);
    expect(guardGap(HOLD_END)).toBeCloseTo(GAP_STAB, 6);
    expect(guardGap(PULL_TUG)).toBeCloseTo(GAP_TUG, 6);
    expect(guardGap(PULLOUT)).toBeCloseTo(GAP_OUT, 6);
    expect(held(GRAB)).toBe(0);
    expect(held(WINDUP)).toBe(1);
    expect(held(APEX)).toBe(1);
    expect(held(KILL)).toBe(1);
    expect(held(PULLOUT)).toBe(1);
    expect(held(PULLOUT + 0.14)).toBe(0);
  });

  it('clips blade to exact gap to base-of-skull surface at stab & post-kill settle (<= 1 cm error, zero poking through) and restores on pull-out and end (K2, E5)', () => {
    const f = fakeApi(-0.85);
    floorKnife.hooks!.begin!(f.api);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 6);

    // At apex: full blade visible (GAP_APEX > BLADE_LEN).
    f.keyR(APEX);
    floorKnife.hooks!.frame!(f.api, APEX, 1 / 60);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 5);
    const savedL = f.L.quaternion.clone();

    // At KILL: blade clipped to exact gap to base-of-skull surface (GAP_STAB).
    f.keyR(KILL);
    floorKnife.hooks!.frame!(f.api, KILL, 1 / 60);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(GUARD_Z - GAP_STAB, 4);
    const neckView = f.api.toView(victimPoint(f.char, 'head', STAB_OFF, new THREE.Vector3()), new THREE.Vector3());
    const guardView = GUARD_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position);
    const bladeDir = bladeOf(f.R.quaternion);
    const drawnLen = GUARD_Z - model.sockets.muzzle!.position.z;
    const tipView = guardView.clone().addScaledVector(bladeDir, drawnLen);
    expect(tipView.distanceTo(neckView)).toBeLessThan(0.01);

    // After KILL: ragdoll settles lower and zeroes yaw; left hand stays smooth and blade still stops cleanly at his skull base.
    f.api.enemy.alive = false;
    f.char.bones[HB.hips]!.position.y = 0.1;
    f.char.root.updateMatrixWorld(true);
    f.L.quaternion.setFromEuler(new THREE.Euler(2.4, -1.8, 1.1));
    f.keyR(KILL + 0.1);
    floorKnife.hooks!.frame!(f.api, KILL + 0.1, 1 / 60);
    expect(f.L.quaternion.angleTo(savedL)).toBeLessThan(1e-5);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(GUARD_Z - GAP_STAB, 4);

    // At PULLOUT: blade is back to full length (GAP_OUT > BLADE_LEN).
    f.keyR(PULLOUT);
    floorKnife.hooks!.frame!(f.api, PULLOUT, 1 / 60);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 5);

    // End always restores full blade even if aborted mid-stab.
    clipBlade(model, GUARD_Z - 0.02);
    floorKnife.hooks!.end!(f.api, true);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 6);
    expect(BLADE_LEN).toBeCloseTo(GUARD_Z - TIP_Z, 6);
  });

  it('runs cleanly when the hands layer has no prop', () => {
    const f = fakeApi(-0.85);
    (f.api as unknown as { prop: () => undefined }).prop = () => undefined;
    expect(() => {
      floorKnife.hooks!.begin!(f.api);
      f.keyR(KILL);
      floorKnife.hooks!.frame!(f.api, KILL, 1 / 60);
      floorKnife.hooks!.end!(f.api, false);
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost integration (E1, E3, E5, S1, S12, S16, S17)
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
  const anim = {
    prone: false,
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(),
    setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

function game() {
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
    downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
    headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
    fling: vi.fn(() => true), giveBack: vi.fn(() => true),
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
  (ctx as { weapons: unknown }).weapons = { current: 'smg', setHolstered: vi.fn(), meleeHold: null as unknown };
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
  const man = (mode: 'floored' | 'crawling') => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (mode === 'floored') s.injuries.floored = true;
    else (s.e.char.anim as { prone: boolean }).prone = true;
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'floorKnife');
  };
  return { ctx, o, x, player, hands, props, log, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the floorKnife scene on the real Outpost (E1, E3, E5)', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  it.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])('preserves the prone root at yaw %f through contact', yaw => {
    const g = game();
    const s = g.man('floored');
    s.e.yaw = yaw;
    g.run(0.3);
    expect(g.start(s)).toBe(true);
    const start = s.e.position.clone();
    g.run(0.42);
    expect(s.e.yaw).toBeCloseTo(yaw);
    expect(s.e.position.distanceTo(start)).toBeLessThan(0.001);
    g.run(1);
  });

  for (const mode of ['floored', 'crawling'] as const) {
    it(`${mode} soldier: eye drops 0.60..0.90 m by 0.25 s and returns, one slash kill at 0.48 s by execute_floorKnife, free at 1.25 s`, () => {
      const g = game();
      const s = g.man(mode);
      g.run(0.3);
      expect(g.x.focused).toBe(s);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      const health = s.e.health;
      const standEyeY = g.player.eye.y;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('floorKnife');
      expect(g.x.metrics.body).toBe('floor');
      g.frame();
      expect(g.props).toEqual(['knife:R:true']);
      let eyeAt025 = standEyeY;
      let eyeBeforeEnd = standEyeY;
      for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
        const now = g.now();
        if (Math.abs(now - 0.25) < 0.01) eyeAt025 = g.player.eye.y;
        if (now >= LENGTH - 0.03 && now < LENGTH) eyeBeforeEnd = g.player.eye.y;
      }
      // E3: eye dropped 0.60..0.90 m by 0.25 s and came back up by the end.
      const dropAt025 = standEyeY - eyeAt025;
      expect(dropAt025).toBeGreaterThanOrEqual(0.6);
      expect(dropAt025).toBeLessThanOrEqual(0.9);
      expect(Math.abs(standEyeY - eyeBeforeEnd)).toBeLessThan(0.05);
      expect(hurt).toBe(0);
      // One kill at the stab (0.48 s) by `execute_floorKnife` (`slash`).
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_floorKnife');
      expect(d.type).toBe('slash');
      expect(d.region).toBe('chest');
      expect(d.amount).toBeCloseTo(health + s.e.armor + 50, 6);
      expect(g.x.metrics.kills).toBe(1);
      // Sound cues within a frame of their keyed times.
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(Math.abs(at('exec_knife_stab') - kills[0]!.t)).toBeLessThan(1e-6);
      expect(Math.abs(at('bone_crack') - kills[0]!.t)).toBeLessThan(1e-6);
      expect(at('knife_swing')).toBeGreaterThanOrEqual(APEX - 1e-6);
      expect(at('knife_swing')).toBeLessThan(APEX + 1 / 60 + 1e-6);
      expect(at('exec_knife_twist')).toBeGreaterThanOrEqual(PULL_TUG - 1e-6);
      expect(at('exec_knife_twist')).toBeLessThan(PULL_TUG + 1 / 60 + 1e-6);
      expect(at('exec_knife_rip')).toBeGreaterThanOrEqual(PULL_CLEAR - 1e-6);
      expect(at('exec_knife_rip')).toBeLessThan(PULL_CLEAR + 1 / 60 + 1e-6);
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }
});

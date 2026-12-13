/**
 * The floor pistol execution (stage E, build plan section 6 "Stage E: floor" and "All scenes"):
 * its contract & times, the Ultramag's sockets & parts against the real model, zero barrel roll,
 * the frame hook's 3.0 cm skull muzzle gap + recoil + post-kill left-hand stability, real Outpost
 * runs on floored and crawling prone soldiers (E1, E3, E4), gore knockdown exclusion (E1),
 * never arm/grenade on a floored man (E6), and tap-of-F head stomp vs hold-of-F execution (E2).
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KickMove, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { makeRange, type Range } from '../../../../weapons/testkit';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { ultramagDef } from '../../../../weapons/viewmodels/models/ultramag';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { AiWorld } from '../../../aiWorld';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { Soldier } from '../../soldier';
import { Executions, isSound } from '../index';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import floorPistol, {
  BACK_OFF,
  BARREL_IN_WRIST,
  CONTACT,
  DROP,
  ELEV,
  GAP,
  GRAB,
  GRIP,
  KILL,
  LENGTH,
  LET_GO,
  MUZZLE,
  MUZZLE_IN_WRIST,
  RISE,
  SKULL,
  gunKey,
  held,
  kick,
  pose,
} from './floorPistol';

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
const gunOf = (wrist: THREE.Quaternion): THREE.Quaternion => wrist.clone().multiply(GRIP_Q.clone().invert());
const topOf = (wrist: THREE.Quaternion): THREE.Vector3 => new THREE.Vector3(0, 1, 0).applyQuaternion(gunOf(wrist));
const muzzleOf = (w: { p: THREE.Vector3; q: THREE.Quaternion }): THREE.Vector3 => MUZZLE_IN_WRIST.clone().applyQuaternion(w.q).add(w.p);
const barrelOf = (q: THREE.Quaternion): THREE.Vector3 => BARREL_IN_WRIST.clone().applyQuaternion(q);

describe('the floorPistol scene: its numbers', () => {
  it('is the registry\'s floorPistol, real, and targets men on the floor (E1)', () => {
    expect(SCENES.find(s => s.id === 'floorPistol')).toBe(floorPistol);
    expect(floorPistol.placeholder).toBeFalsy();
    expect(floorPistol.bodies).toEqual(['floor']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(floorPistol, sounds)).toEqual([]);
  });

  it('at most 1.3 s (1.25 s), kill at 0.70 s, gun back from 1.10 s, drop 0.60..0.90 m (S1, E3)', () => {
    expect(floorPistol.length).toBeLessThanOrEqual(1.3);
    expect(floorPistol.length).toBeCloseTo(LENGTH, 6);
    expect(floorPistol.killAt).toBeCloseTo(KILL, 6);
    expect(floorPistol.drawAt).toBeCloseTo(1.1, 6);
    expect(floorPistol.tail ?? 0).toBe(0);
    expect(DROP).toBeGreaterThanOrEqual(0.6);
    expect(DROP).toBeLessThanOrEqual(0.9);
    expect(floorPistol.framing.floor?.drop).toBeCloseTo(DROP, 6);
  });

  it('needs an intact head', () => {
    const f: PickFacts = { body: 'floor', state: 'floor', headWhole: true, armR: false, armL: false, lane: false, weapon: 'smg', type: 'trooper' };
    expect(floorPistol.allowed!(f)).toBe(true);
    expect(floorPistol.allowed!({ ...f, headWhole: false })).toBe(false);
  });

  it('never allows or picks headRip or grenade for a man on the floor (E6)', () => {
    for (const weapon of ['ultramag', 'crowbar', 'rocket'] as const) {
      const f: PickFacts = { body: 'floor', state: 'floor', headWhole: true, armR: true, armL: true, lane: true, weapon, type: 'trooper' };
      const allowedList = allowedScenes(SCENES, f);
      const allowed = allowedList.map(s => s.id);
      expect(allowed).toContain('floorPistol');
      expect(allowed).toContain('floorKnife');
      expect(allowed).toContain('stomp');
      expect(allowed).not.toContain('headRip');
      expect(allowed).not.toContain('grenade');
      expect(pickScene(allowedList, f, [], 'headRip')?.id).not.toBe('headRip');
      expect(pickScene(allowedList, f, [], 'grenade')?.id).not.toBe('grenade');
      const recent: ('floorPistol' | 'floorKnife' | 'stomp')[] = [];
      for (let i = 0; i < 200; i++) {
        const picked = pickScene(allowedList, f, recent);
        expect(picked).not.toBeNull();
        expect(picked!.id === 'floorPistol' || picked!.id === 'floorKnife' || picked!.id === 'stomp').toBe(true);
        expect(picked!.id).not.toBe('headRip');
        expect(picked!.id).not.toBe('grenade');
        recent.push(picked!.id as 'floorPistol' | 'floorKnife' | 'stomp');
        if (recent.length > 2) recent.shift();
      }
    }
  });

  it('left hand is flat on his back from GRAB to LET_GO; Ultramag is in right hand in pistol grip (E4, S6)', () => {
    const on = floorPistol.left.filter(k => 'on' in k.at);
    expect(on.map(k => k.t)).toEqual([GRAB, LET_GO]);
    for (const k of on) {
      expect((k.at as { on: string }).on).toBe('back');
      expect((k.at as { off: V3 }).off).toEqual(BACK_OFF);
    }
    expect(floorPistol.props).toEqual([{ t: 0.01, prop: 'pistol', hand: 'R', show: true }]);
    for (const k of floorPistol.right) expect(k.pose).toBe(HANDS.grip);
    const atKill = floorPistol.right.find(k => Math.abs(k.t - KILL) < 1e-9)!;
    expect(atKill.trigger).toBe(1);
  });

  it('shot cues fire on KILL and contact gap is 2 to 4 cm off his skull (E4, S16)', () => {
    const at = floorPistol.cues.filter(c => Math.abs(c.t - KILL) < 1e-9);
    const has = (f: (c: Cue) => boolean): boolean => at.some(f);
    expect(has(c => 'sound' in c && c.sound === 'ultramag_shot' && c.at === 'player' && (c.volume ?? 1) === 1)).toBe(true);
    expect(has(c => 'kick' in c && c.kick[0] === -0.05 && c.kick[1] === 0)).toBe(true);
    expect(has(c => 'shake' in c && c.shake === 0.3)).toBe(true);
    expect(has(c => 'call' in c && c.call === 'shot')).toBe(true);
    expect(Math.max(...floorPistol.cues.map(c => c.t))).toBeCloseTo(KILL, 6);
    expect(floorPistol.contact).toEqual({ t: CONTACT + 0.01, at: 'head', off: SKULL, prop: 'pistol', socket: 'muzzle' });
    expect(GAP).toBeGreaterThanOrEqual(0.02);
    expect(GAP).toBeLessThanOrEqual(0.04);
    const k = floorPistol.kill!;
    expect(k.type).toBe('bullet');
    expect(k.region).toBe('head');
    expect(k.over).toBe(60);
    expect(k.fling).toBeUndefined();
    expect(k.dir[1]).toBeLessThan(-0.5);
  });
});

describe('the floorPistol scene: the Ultramag in the hand', () => {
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
    model = ultramagDef(kit).model;
    model.root.position.set(0, 0, 0);
    model.root.quaternion.identity();
    model.root.updateMatrixWorld(true);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('matches the real Ultramag gripR and muzzle sockets and moving parts', () => {
    const grip = model.sockets.gripR!;
    const muzzle = new THREE.Vector3().setFromMatrixPosition(model.sockets.muzzle!.matrixWorld);
    expect(muzzle.distanceTo(v(MUZZLE))).toBeLessThan(0.0005);
    const inWrist = muzzle.clone().applyMatrix4(grip.matrixWorld.clone().invert());
    expect(inWrist.distanceTo(MUZZLE_IN_WRIST)).toBeLessThan(0.0005);
    const q = new THREE.Quaternion().setFromRotationMatrix(grip.matrixWorld);
    const barrel = new THREE.Vector3(0, 0, -1).applyQuaternion(q.invert());
    expect(deg(barrel.angleTo(BARREL_IN_WRIST))).toBeLessThan(0.05);
    for (const name of ['slide', 'weight', 'hammer', 'trigger']) expect(model.parts[name], name).toBeDefined();
  });

  it('gunKey with muzzle:true places the muzzle at the requested view point', () => {
    const at: V3 = [0.01, 0.02, -0.56];
    for (const pitch of [0.1, 0.3, 0.5]) {
      const w = wristOf(gunKey(0, at, pitch, { muzzle: true }));
      expect(muzzleOf(w).distanceTo(v(at))).toBeLessThan(1e-6);
    }
  });
});

describe('the floorPistol scene: the gun never rolls about its barrel (S6)', () => {
  const right = floorPistol.right;

  it('every right key turns only about one axis perpendicular to the barrel', () => {
    const gun = (k: HandKey): THREE.Quaternion => gunOf(wristOf(k).q);
    const first = gun(right[0]!);
    let axis: THREE.Vector3 | null = null;
    for (const k of right) {
      expect('view' in k.at).toBe(true);
      const d = gun(k).multiply(first.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
      if (angle < 1e-6) continue;
      const a = new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(Math.sign(d.w) || 1);
      if (axis) expect(Math.abs(a.dot(axis))).toBeGreaterThan(1 - 1e-9);
      axis ??= a;
      expect(Math.abs(barrelOf(wristOf(k).q).dot(a))).toBeLessThan(1e-6);
    }
    expect(axis).not.toBeNull();
  });

  it('neighbouring keys are under 25 degrees apart and core straight-line blend twist stays under 0.5 degrees', () => {
    for (let i = 1; i < right.length; i++) {
      const a = barrelOf(wristOf(right[i - 1]!).q);
      const b = barrelOf(wristOf(right[i]!).q);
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
          const bar = barrelOf(q);
          sum += 2 * Math.atan2(d.x * bar.x + d.y * bar.y + d.z * bar.z, d.w);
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
    expect(right[right.length - 1]!.t).toBeLessThanOrEqual(floorPistol.drawAt);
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
  root.position.set(0, 0, -0.6);
  bones[HB.hips]!.position.y = 0.16;
  bones[HB.hips]!.rotation.x = 1.4;
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(80, 1.6);
  camera.position.set(0, 0.8, 0);
  camera.rotation.x = camPitch;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
  viewCamera.updateMatrixWorld(true);
  const L = { position: new THREE.Vector3(-0.1, -0.2, -0.5), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.3, -0.1)) };
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const part = () => new THREE.Group();
  const parts = { slide: part(), weight: part(), hammer: part(), trigger: part() };
  const flashes: { at: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  const fx = { muzzleFlash: vi.fn((at: THREE.Vector3, dir: THREE.Vector3) => { flashes.push({ at: at.clone(), dir: dir.clone() }); }), shellCasing: vi.fn() };
  const lights = { flash: vi.fn() };
  const char = { rig, root, bones } as unknown as CharacterInstance;
  const api = {
    ctx: { render: { camera, viewCamera, lights }, fx, player: { yaw: 0 } },
    enemy: { alive: true, yaw: 1.88 }, char, body: 'floor',
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    hand: (side: 'L' | 'R') => (side === 'L' ? L : R),
    prop: () => ({ parts }),
  } as unknown as SceneApi;
  const keyR = (t: number): void => {
    const keys = floorPistol.right;
    let i = keys.length - 1;
    while (i > 0 && keys[i]!.t > t) i--;
    const w = wristOf(keys[i]!);
    R.position.copy(w.p);
    R.quaternion.copy(w.q);
  };
  return { api, L, R, camera, char, parts, fx, lights, flashes, keyR };
}

describe('the floorPistol scene: the frame hook', () => {
  it('holds the gun from CONTACT through the shot recoil and releases cleanly', () => {
    expect(held(RISE)).toBe(0);
    expect(held(CONTACT)).toBe(1);
    expect(held(KILL)).toBe(1);
    expect(held(KILL + 0.05)).toBe(1);
    expect(held(KILL + 0.25)).toBe(0);
    expect(kick(0)).toBe(0);
    expect(kick(0.03)).toBeCloseTo(1, 6);
    expect(kick(0.3)).toBeLessThan(0.05);
  });

  for (const pitch of [-0.5, -0.75, -1.0]) {
    it(`puts the muzzle ${GAP * 100} cm off his skull along the barrel at camera pitch ${pitch} (E4)`, () => {
      const f = fakeApi(pitch);
      floorPistol.hooks!.begin!(f.api);
      for (const t of [CONTACT, 0.62, KILL - 0.01]) {
        f.keyR(t);
        floorPistol.hooks!.frame!(f.api, t, 1 / 60);
        const muzzle = MUZZLE_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position).applyMatrix4(f.camera.matrixWorld);
        const barrel = barrelOf(f.R.quaternion).transformDirection(f.camera.matrixWorld);
        const skull = victimPoint(f.char, 'head', SKULL, new THREE.Vector3());
        const wantBarrel = new THREE.Vector3(0, 0, -1).applyQuaternion(pose(ELEV - pitch, new THREE.Quaternion())).transformDirection(f.camera.matrixWorld);
        expect(muzzle.distanceTo(skull)).toBeCloseTo(GAP, 5);
        expect(skull.clone().sub(muzzle).normalize().dot(barrel)).toBeGreaterThan(0.9999);
        expect(barrel.dot(wantBarrel)).toBeGreaterThan(0.9999);
        expect(Math.abs(deg(Math.asin(barrel.y)) - deg(ELEV))).toBeLessThan(8);
      }
    });
  }

  it('recoil drives slide, hammer, trigger and barrel flip; left hand stays smooth after KILL', () => {
    const f = fakeApi(-0.75);
    floorPistol.hooks!.begin!(f.api);
    const at = (t: number) => {
      f.keyR(t);
      floorPistol.hooks!.frame!(f.api, t, 1 / 60);
      return { slide: f.parts.slide.position.z, hammer: f.parts.hammer.rotation.x, trigger: f.parts.trigger.rotation.x, barrel: barrelOf(f.R.quaternion), top: topOf(f.R.quaternion) };
    };
    const before = at(KILL - 0.05);
    const savedL = f.L.quaternion.clone();
    expect(before.slide).toBe(0);
    expect(at(KILL - 0.016).trigger).toBeLessThan(-0.3);
    // Ragdoll zeroes yaw on death: left hand keeps its saved orientation instead of snapping.
    f.api.enemy.alive = false;
    f.L.quaternion.setFromEuler(new THREE.Euler(2.5, -2.0, 1.5));
    const after = at(KILL + 0.04);
    expect(after.slide).toBeCloseTo(0.074 * 0.9, 4);
    expect(after.hammer).toBeGreaterThan(0.4);
    expect(deg(after.barrel.angleTo(before.barrel))).toBeGreaterThan(4);
    expect(after.barrel.clone().sub(before.barrel).dot(before.top)).toBeGreaterThan(0);
    expect(f.L.quaternion.angleTo(savedL)).toBeLessThan(1e-5);
    const home = at(KILL + 0.3);
    expect(home.slide).toBeCloseTo(0, 6);
    expect(home.trigger).toBe(0);
  });

  it('the shot cue draws one flash, one light, and one pistol casing at his skull', () => {
    const f = fakeApi(-0.75);
    floorPistol.hooks!.cue!(f.api, 'other');
    expect(f.fx.muzzleFlash).not.toHaveBeenCalled();
    floorPistol.hooks!.cue!(f.api, 'shot');
    expect(f.fx.muzzleFlash).toHaveBeenCalledTimes(1);
    expect(f.lights.flash).toHaveBeenCalledTimes(1);
    expect(f.fx.shellCasing).toHaveBeenCalledTimes(1);
    expect(f.flashes[0]!.at.distanceTo(victimPoint(f.char, 'head', SKULL, new THREE.Vector3()))).toBeLessThan(1e-9);
  });

  it('runs cleanly when the hands layer has no prop', () => {
    const f = fakeApi(-0.75);
    (f.api as unknown as { prop: () => undefined }).prop = () => undefined;
    expect(() => {
      floorPistol.hooks!.begin!(f.api);
      f.keyR(CONTACT);
      floorPistol.hooks!.frame!(f.api, CONTACT, 1 / 60);
      floorPistol.hooks!.frame!(f.api, KILL + 0.02, 1 / 60);
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost integration (E1, E3, E4, S1, S12, S16, S17)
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
  let goreDowned = false;
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
    downed: vi.fn(() => (goreDowned ? { standing: false } : null)),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(),
    slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true),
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
    position: new THREE.Vector3(0, 0, 6), eye: new THREE.Vector3(0, 1.62, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, -0.5, -0.866).normalize(),
    yaw: 0, pitch: -0.52, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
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
  const man = (mode: 'floored' | 'crawling' | 'goreDown') => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    if (mode === 'floored') {
      s.injuries.floored = true;
    } else if (mode === 'crawling') {
      (s.e.char.anim as { prone: boolean }).prone = true;
    } else {
      s.injuries.floored = true;
      s.e.center.set(0, 0.25, 4);
      s.e.char.bones[HB.hips]!.position.set(0, 0.16, 0);
      s.e.char.bones[HB.hips]!.rotation.x = 1.4;
      s.e.char.root.updateMatrixWorld(true);
      goreDowned = true;
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'floorPistol');
  };
  return { ctx, o, x, player, hands, props, log, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the floorPistol scene on the real Outpost (E1, E3, E4)', () => {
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
    it(`${mode} soldier: targeted, eye drops 0.60..0.90 m by 0.25 s and returns, one kill at 0.70 s by execute_floorPistol, free at 1.25 s`, () => {
      const g = game();
      const s = g.man(mode);
      g.run(0.3);
      // Focused as a valid floor target (E1).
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
      expect(g.x.metrics.id).toBe('floorPistol');
      expect(g.x.metrics.body).toBe('floor');
      g.frame();
      expect(g.props).toEqual(['pistol:R:true']);
      let eyeAt025 = standEyeY;
      let eyeBeforeEnd = standEyeY;
      for (let i = 0; i < Math.round(1.7 * 60); i++) {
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
      // One kill at 0.70 s through Outpost.killOutright (`execute_floorPistol`).
      expect(kills.length).toBe(1);
      expect(vi.mocked(g.ctx.gore.headshot).mock.calls.map(call => call[3])).toEqual(['burst']);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_floorPistol');
      expect(d.type).toBe('bullet');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + 60, 6);
      expect(g.x.metrics.kills).toBe(1);
      // Shot sound, kick and shake on the kill frame.
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      for (const what of ['ultramag_shot', 'camera.kick(-0.05,0)', 'camera.addTrauma(0.3)']) {
        expect(Math.abs(at(what) - kills[0]!.t), what).toBeLessThan(1e-6);
      }
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }

  it('a soldier held on the floor by gore after a knockdown is only targeted when hurt/dazed, and auto-picks stomp (E1)', () => {
    const g = game();
    const s = g.man('goreDown');
    // Unhurt 100%-HP downed ragdoll is NOT a free instant stomp.
    g.run(0.3);
    expect(g.x.focused).toBeNull();
    expect(g.x.hold.offer()).toBe(false);
    // Once hurt (<= 60% HP), he becomes a downed stomp target.
    s.e.health = Math.round(s.e.maxHealth * 0.5);
    g.run(0.3);
    expect(g.x.focused).toBe(s);
    expect(g.x.hold.offer()).toBe(true);
    // Floor pistol is disallowed on downed physics ragdolls; requesting it still falls back to stomp.
    expect(g.x.startOn(s, 'floorPistol')).toBe(true);
    expect(g.x.metrics.id).toBe('stomp');
    expect(g.x.metrics.body).toBe('downed');
  });
});

// ---------------------------------------------------------------------------------------------
// E2: Unified Tap-F on a floored man immediately executes when looking down; Sparta-kicks when looking ahead
// ---------------------------------------------------------------------------------------------

describe('E2: Unified Tap-F executes prompted floor target immediately; level gaze Sparta-kicks', () => {
  let r: Range;
  beforeAll(async () => {
    r = await makeRange();
  });

  function setupFloorTarget(lookDown: boolean) {
    r.reset();
    r.player.position.set(0, 0, 0);
    r.player.eye.set(0, 1.62, 0);
    if (lookDown) {
      r.player.forward.set(0, -0.58, -0.81).normalize();
    } else {
      r.player.forward.set(0, 0, -1);
    }
    r.player.grounded = true;
    Object.assign(r.player, { state: 'ground', parked: false });
    r.weapons.give('smg');
    r.weapons.switchTo('smg');
    r.run(0.5);
    const kicks: KickMove[] = [];
    r.ctx.viewmodel.kick = vi.fn((move: KickMove) => { kicks.push(move); });
    (r.ctx.viewmodel as { execHands?: unknown }).execHands = {};
    const hud = { hitMarker() {}, feed() {}, follow: vi.fn(() => () => {}), hold: vi.fn() };
    r.ctx.hud = hud as unknown as typeof r.ctx.hud;
    const d = r.enemies.add(0, -1.6, 100);
    d.center.set(0, 0.35, -1.6);
    const headIdx = d.char.rig.bones.findIndex(b => b.name === 'head');
    if (headIdx >= 0) {
      d.char.bones[headIdx]!.position.set(0, 0.25, -1.6);
      d.char.bones[headIdx]!.updateMatrixWorld(true);
    }
    (d.char as unknown as { anim: { prone: boolean } }).anim = { prone: true };
    Object.assign(d, {
      id: 'trooper', isBoss: false, machine: false, scriptedNpc: false, pinned: false, carried: false, burning: 0,
      nonHostile: false, attack: null, yaw: 0, def: { chest: 0.3, radius: 0.45 }, maim: { legs: 2, arms: 2 },
    });
    const s = new Soldier();
    s.e = d as unknown as Soldier['e'];
    s.injuries.floored = true;
    const o = { soldiers: [s], comms: { silence() {}, say() {} }, killOutright: vi.fn(), dropWeapon: vi.fn() };
    const x = new Executions({ ctx: r.ctx, now: 0 } as unknown as AiWorld, o as unknown as Outpost);
    x.init();
    const begin = vi.fn();
    x.hold.begin = begin;
    const frame = () => {
      (x as unknown as { w: { now: number } }).w.now = r.ctx.time.elapsed;
      x.update();
      r.run(1 / 60);
    };
    for (let i = 0; i < 12; i++) frame();
    return { x, kicks, begin, frame };
  }

  afterEach(() => {
    r.weapons.meleeHold = null;
  });

  it('tapping F while looking down at a prompted floored man begins the finisher immediately with no kick hijack (E2)', () => {
    const t = setupFloorTarget(true);
    expect(t.x.focused).not.toBeNull();
    expect(t.x.hold.offer()).toBe(true);
    r.input.simulate('melee', true);
    t.frame();
    r.input.simulate('melee', false);
    t.frame();
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
  });

  it('tapping F while looking straight ahead inside the Sparta kick hitbox executes a floored man instead of kicking; turning away Sparta-kicks (E2)', () => {
    const t = setupFloorTarget(false);
    expect(t.x.focused).not.toBeNull();
    expect(t.x.hold.offer()).toBe(true);
    r.input.simulate('melee', true);
    t.frame();
    r.input.simulate('melee', false);
    t.frame();
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);

    // Outside the Sparta kick horizontal cone: F falls through cleanly to a Sparta kick.
    r.player.forward.set(0, 0, 1);
    t.frame();
    expect(t.x.focused).toBeNull();
    expect(t.x.hold.offer()).toBe(false);
    r.input.simulate('melee', true);
    t.frame();
    r.input.simulate('melee', false);
    t.frame();
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual(['kick']);
  });
});

/**
 * The pistol execution (stage B, build plan section 6 "Stage B" and "All scenes"): its times, the Ultramag's numbers against
 * the real model, the gun that only ever pitches, the muzzle the frame hook puts under his jaw, what happens on the frame of
 * the kill, and the whole scene once on the real Outpost and damage model.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { ultramagDef } from '../../../../weapons/viewmodels/models/ultramag';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type ExecId, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import pistol, { BARREL_IN_WRIST, CONTACT, ELEV, GAP, GRAB, GRIP, JAW, KILL, LET_GO, MUZZLE, MUZZLE_IN_WRIST, YANK, gunKey, held, kick } from './pistol';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

/** The wrist frame the core builds from a key (viewmodels/execution.ts `wristFrame`). */
function wristOf(k: { at: HandKey['at']; palm: V3; fingers: V3 }): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(v((k.at as { view: V3 }).view), v(k.palm), v(k.fingers), p, q);
  return { p, q };
}
/** The grip socket's frame in the gun, as `Model.hand` builds it from the grip's numbers: the gun's turn is the wrist's less that. */
const GRIP_Q = (() => {
  const z = v(GRIP.fingers).negate().normalize();
  const x = v(GRIP.side);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();
/** The gun's own turn for a wrist's, and the way its top (its sights) faces. */
const gunOf = (wrist: THREE.Quaternion): THREE.Quaternion => wrist.clone().multiply(GRIP_Q.clone().invert());
const topOf = (wrist: THREE.Quaternion): THREE.Vector3 => new THREE.Vector3(0, 1, 0).applyQuaternion(gunOf(wrist));
const muzzleOf = (w: { p: THREE.Vector3; q: THREE.Quaternion }): THREE.Vector3 => MUZZLE_IN_WRIST.clone().applyQuaternion(w.q).add(w.p);
const barrelOf = (q: THREE.Quaternion): THREE.Vector3 => BARREL_IN_WRIST.clone().applyQuaternion(q);

describe('the pistol scene: its numbers', () => {
  it('is the registry\'s pistol, real, for a man on his feet and one on his knees', () => {
    expect(SCENES.find(s => s.id === 'pistol')).toBe(pistol);
    expect(pistol.placeholder).toBeFalsy();
    expect(pistol.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(pistol, sounds)).toEqual([]);
  });

  it('1.25 s, the kill at 0.70, the gun back from 1.10 (S1)', () => {
    expect(pistol.length).toBeCloseTo(1.25, 6);
    expect(pistol.killAt).toBeCloseTo(0.7, 6);
    expect(pistol.drawAt).toBeCloseTo(1.1, 6);
    expect(pistol.tail ?? 0).toBe(0);
  });

  it('needs a head, and nothing else', () => {
    const f: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: false, armL: false, lane: false, weapon: 'smg', type: 'trooper' };
    expect(pistol.allowed!(f)).toBe(true);
    expect(pistol.allowed!({ ...f, headWhole: false })).toBe(false);
  });

  it('the left hand is shut on his collar from 0.20 to 0.85 s, and he is yanked 0.12 m in (B1)', () => {
    const on = pistol.left.filter(k => 'on' in k.at);
    expect(on.map(k => k.t)).toEqual([GRAB, LET_GO]);
    expect(GRAB).toBeCloseTo(0.2, 6);
    expect(LET_GO).toBeCloseTo(0.85, 6);
    for (const k of on) {
      expect((k.at as { on: string }).on).toBe('collar');
      expect(k.pose).toBe(HANDS.foregrip);
    }
    // The same spot at both ends: the hand does not slide on him.
    expect((on[0]!.at as { off: V3 }).off).toEqual((on[1]!.at as { off: V3 }).off);
    const pulls = pistol.victim.map(k => k.pull ?? 0);
    expect(Math.max(...pulls)).toBeCloseTo(YANK, 6);
    expect(YANK).toBeCloseTo(0.12, 6);
    // Yanked by 0.30 s, and his root still from then to the kill.
    const yanked = pistol.victim.find(k => (k.pull ?? 0) === YANK)!;
    expect(yanked.t).toBeCloseTo(0.3, 6);
    for (const k of pistol.victim) if (k.t >= yanked.t) expect(k.pull).toBe(YANK);
  });

  it('the Ultramag is in the right hand for the whole scene, in the pistol grip (B2, S6)', () => {
    expect(pistol.props).toEqual([{ t: 0.01, prop: 'pistol', hand: 'R', show: true }]);
    for (const k of pistol.right) expect(k.pose).toBe(HANDS.grip);
    // The finger takes up the trigger and has it pulled at the kill.
    const at = pistol.right.find(k => Math.abs(k.t - KILL) < 1e-9)!;
    expect(at.trigger).toBe(1);
  });

  it('everything of the shot is on the kill time: the sound, the kick, the shake, the flash (B5, S16)', () => {
    const at = pistol.cues.filter(c => Math.abs(c.t - KILL) < 1e-9);
    const has = (f: (c: Cue) => boolean): boolean => at.some(f);
    expect(has(c => 'sound' in c && c.sound === 'ultramag_shot' && c.at === 'player' && (c.volume ?? 1) === 1)).toBe(true);
    expect(has(c => 'kick' in c && c.kick[0] === -0.05 && c.kick[1] === 0)).toBe(true);
    expect(has(c => 'shake' in c && c.shake === 0.3)).toBe(true);
    expect(has(c => 'call' in c && c.call === 'shot')).toBe(true);
    // No cue after the kill: nothing is left to play on a dead man.
    expect(Math.max(...pistol.cues.map(c => c.t))).toBeCloseTo(KILL, 6);
  });

  it('the kill is a bullet up through the head, his health + 60, with no throw (B6)', () => {
    const k = pistol.kill!;
    expect(k.type).toBe('bullet');
    expect(k.region).toBe('head');
    expect(k.over).toBe(60);
    expect(k.gib).toBeFalsy();
    expect(k.fling).toBeUndefined();
    // Up and toward his back.
    expect(k.dir[1]).toBeGreaterThan(0.5);
    expect(k.dir[2]).toBeLessThan(0);
    expect(k.dir[0]).toBe(0);
  });

  it('the contact the metrics measure is the muzzle against the point under his jaw, just after 0.55 s (B3)', () => {
    expect(pistol.contact).toEqual({ t: CONTACT + 0.01, at: 'chin', off: JAW, prop: 'pistol', socket: 'muzzle' });
    expect(CONTACT).toBeCloseTo(0.55, 6);
    expect(GAP).toBeGreaterThanOrEqual(0.015);
    expect(GAP).toBeLessThanOrEqual(0.03);
  });
});

describe('the pistol scene: the Ultramag in the hand', () => {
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

  it('the scene\'s grip and muzzle numbers are the model\'s own sockets', () => {
    const grip = model.sockets.gripR!;
    const muzzle = new THREE.Vector3().setFromMatrixPosition(model.sockets.muzzle!.matrixWorld);
    expect(muzzle.distanceTo(v(MUZZLE))).toBeLessThan(0.0005);
    // The muzzle and the barrel seen from the wrist, as the scene has them, against the model's socket.
    const inWrist = muzzle.clone().applyMatrix4(grip.matrixWorld.clone().invert());
    expect(inWrist.distanceTo(MUZZLE_IN_WRIST)).toBeLessThan(0.0005);
    const q = new THREE.Quaternion().setFromRotationMatrix(grip.matrixWorld);
    const barrel = new THREE.Vector3(0, 0, -1).applyQuaternion(q.invert());
    expect(deg(barrel.angleTo(BARREL_IN_WRIST))).toBeLessThan(0.05);
    // And the palm's contact on the grip.
    expect(GRIP.contact).toEqual([0.0216, -0.063, 0.0693]);
  });

  it('the moving parts the frame hook writes exist on the gun', () => {
    for (const name of ['slide', 'weight', 'hammer', 'trigger']) expect(model.parts[name], name).toBeDefined();
  });

  it('a key by its muzzle puts the muzzle there, at the asked pitch', () => {
    const at: V3 = [0.01, 0.1, -0.42];
    for (const pitch of [0.3, 1.0, 1.6]) {
      const w = wristOf(gunKey(0, at, pitch, { muzzle: true }));
      expect(muzzleOf(w).distanceTo(v(at))).toBeLessThan(1e-6);
      // Up from straight ahead by the pitch (the lean is to the side, on the screen).
      const b = barrelOf(w.q);
      expect(Math.atan2(Math.hypot(b.x, b.y), -b.z)).toBeCloseTo(pitch, 4);
    }
  });
});

describe('the pistol scene: the gun rises and tips up, it never rolls (B4, S6)', () => {
  const right = pistol.right;

  it('every key is the same gun turned about one line across the screen, and that line is across the barrel', () => {
    const gun = (k: HandKey): THREE.Quaternion => gunOf(wristOf(k).q);
    const first = gun(right[0]!);
    let axis: THREE.Vector3 | null = null;
    for (const k of right) {
      expect('view' in k.at).toBe(true);
      const d = gun(k).multiply(first.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
      if (angle < 1e-6) continue;
      const a = new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(Math.sign(d.w) || 1);
      // The same line for every key (either way round it).
      if (axis) expect(Math.abs(a.dot(axis))).toBeGreaterThan(1 - 1e-9);
      axis ??= a;
      // Across the barrel: a turn about it tips the barrel and never turns the gun about the barrel.
      expect(Math.abs(barrelOf(wristOf(k).q).dot(a))).toBeLessThan(1e-6);
    }
    // And that line is nearly the screen's own left-to-right: the gun rises and tips up.
    expect(axis).not.toBeNull();
    expect(Math.abs(axis!.dot(new THREE.Vector3(1, 0, 0)))).toBeGreaterThan(0.99);
    expect(Math.abs(axis!.z)).toBeLessThan(1e-6);
  });

  it('the gun is held over on its side the whole way: its top to the player\'s left, the grip and the hand to the right', () => {
    for (const k of right) {
      const q = wristOf(k).q;
      const top = topOf(q);
      const barrel = barrelOf(q);
      // Where its top would face held upright (the line the gun pitches about, crossed with the barrel): the top is 70
      // degrees over from that in every key, to the left.
      const upright = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.12).cross(barrel).normalize();
      const over = deg(Math.acos(Math.max(-1, Math.min(1, top.dot(upright)))));
      expect(over).toBeGreaterThan(69.5);
      expect(over).toBeLessThan(70.5);
      expect(top.x).toBeLessThan(0);
    }
  });

  it('neighbouring keys are under 25 degrees apart, so the core\'s straight-line blend cannot lean the gun', () => {
    for (let i = 1; i < right.length; i++) {
      const a = barrelOf(wristOf(right[i - 1]!).q);
      const b = barrelOf(wristOf(right[i]!).q);
      expect(deg(a.angleTo(b)), `keys ${i - 1} to ${i}`).toBeLessThan(25);
    }
  });

  it('blended as the core blends (positions and directions in a straight line), the twist about the barrel stays under 0.5 degrees', () => {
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
          // This step's turn split into a swing and a twist about the barrel, as the metrics' `gunRoll` does.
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

  it('the hand starts and ends low out of shot, and is on the screen only between', () => {
    const y = (k: HandKey): number => (k.at as { view: V3 }).view[1];
    expect(y(right[0]!)).toBeLessThan(-0.4);
    expect(y(right[right.length - 1]!)).toBeLessThan(-0.4);
    expect(right[right.length - 1]!.t).toBeLessThanOrEqual(pistol.drawAt);
  });
});

/** A stand-in for what a hook reaches: a man's head bones in the world, two cameras, the right hand's target, the gun's parts. */
function fakeApi(camPitch: number) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  // He stands 0.5 m in front of the player, facing them, his head tipped back a little.
  root.position.set(0, 0, -0.5);
  bones[HB.head]!.rotation.x = -0.4;
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(80, 1.6);
  camera.position.set(0, 1.76, 0);
  camera.rotation.x = camPitch;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
  viewCamera.updateMatrixWorld(true);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const part = () => new THREE.Group();
  const parts = { slide: part(), weight: part(), hammer: part(), trigger: part() };
  // The real effects read the point at once; the scene reuses its vector, so the stand-in keeps a copy.
  const flashes: { at: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  const fx = { muzzleFlash: vi.fn((at: THREE.Vector3, dir: THREE.Vector3) => { flashes.push({ at: at.clone(), dir: dir.clone() }); }), shellCasing: vi.fn() };
  const lights = { flash: vi.fn() };
  const char = { rig, root, bones } as unknown as CharacterInstance;
  const api = {
    ctx: { render: { camera, viewCamera, lights }, fx, player: { yaw: 0 } },
    enemy: { alive: true, yaw: 0 }, char, body: 'stand',
    // Both cameras at one field of view: a world point in the arms' space is the point in the camera's.
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    hand: () => R,
    prop: () => ({ parts }),
  } as unknown as SceneApi;
  /** The right hand's target as the core has it at `t`, from the keys. */
  const key = (t: number): void => {
    const keys = pistol.right;
    let i = keys.length - 1;
    while (i > 0 && keys[i]!.t > t) i--;
    const w = wristOf(keys[i]!);
    R.position.copy(w.p);
    R.quaternion.copy(w.q);
  };
  return { api, R, camera, char, parts, fx, lights, flashes, key };
}

describe('the pistol scene: the frame hook', () => {
  it('holds the gun from the contact through the kick, and not before the rise or once it is given back', () => {
    expect(held(0.3)).toBe(0);
    expect(held(CONTACT)).toBe(1);
    expect(held(KILL)).toBe(1);
    expect(held(KILL + 0.1)).toBe(1);
    expect(held(KILL + 0.3)).toBe(0);
    expect(kick(0)).toBe(0);
    expect(kick(0.03)).toBeCloseTo(1, 6);
    expect(kick(0.3)).toBeLessThan(0.05);
  });

  for (const pitch of [-0.2, -0.75, -1.0]) {
    it(`puts the muzzle ${GAP * 100} cm under his jaw along the barrel, the barrel ${Math.round(deg(ELEV))} degrees up in the world, the camera pitched ${pitch} (B3, B7)`, () => {
      const f = fakeApi(pitch);
      pistol.hooks!.begin!(f.api);
      for (const t of [CONTACT, 0.6, KILL - 0.01]) {
        f.key(t);
        pistol.hooks!.frame!(f.api, t, 1 / 60);
        const muzzle = MUZZLE_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position).applyMatrix4(f.camera.matrixWorld);
        const barrel = barrelOf(f.R.quaternion).transformDirection(f.camera.matrixWorld);
        const jaw = victimPoint(f.char, 'chin', JAW, new THREE.Vector3());
        expect(muzzle.distanceTo(jaw)).toBeCloseTo(GAP, 5);
        // On the barrel's own line to his jaw, not beside it.
        expect(jaw.clone().sub(muzzle).normalize().dot(barrel)).toBeGreaterThan(0.9999);
        // Up in the world by ELEV (the small lean on the screen takes under a degree off it), pointing away from the player.
        expect(Math.abs(deg(Math.asin(barrel.y)) - deg(ELEV))).toBeLessThan(1);
        expect(barrel.z).toBeLessThan(0);
        // From the chin toward the crown within 20 degrees.
        const skull = victimPoint(f.char, 'crown', undefined, new THREE.Vector3()).sub(victimPoint(f.char, 'chin', undefined, new THREE.Vector3())).normalize();
        expect(deg(barrel.angleTo(skull))).toBeLessThan(20);
      }
    });
  }

  it('leaves the hand to the keys before the rise', () => {
    const f = fakeApi(-0.5);
    pistol.hooks!.begin!(f.api);
    f.key(0.1);
    const p = f.R.position.clone(), q = f.R.quaternion.clone();
    pistol.hooks!.frame!(f.api, 0.1, 1 / 60);
    expect(f.R.position.distanceTo(p)).toBe(0);
    expect(f.R.quaternion.angleTo(q)).toBeLessThan(1e-6);
  });

  it('the shot: the slide runs back and comes home, the hammer with it, the trigger held, the muzzle kicks up', () => {
    const f = fakeApi(-0.5);
    pistol.hooks!.begin!(f.api);
    const at = (t: number) => {
      f.key(t);
      pistol.hooks!.frame!(f.api, t, 1 / 60);
      return { slide: f.parts.slide.position.z, hammer: f.parts.hammer.rotation.x, trigger: f.parts.trigger.rotation.x, barrel: barrelOf(f.R.quaternion), top: topOf(f.R.quaternion) };
    };
    const before = at(KILL - 0.05);
    expect(before.slide).toBe(0);
    expect(before.trigger).toBe(0);
    const pulled = at(KILL - 0.016);
    expect(pulled.trigger).toBeLessThan(-0.3);
    f.api.enemy.alive = false;
    // The frame of the kill (a 60 Hz frame lands up to 16 ms past it): the slide already moving back.
    expect(at(KILL + 0.016).slide).toBeGreaterThan(0.02);
    const back = at(KILL + 0.05);
    expect(back.slide).toBeCloseTo(0.074 * 0.9, 4);
    expect(back.hammer).toBeGreaterThan(0.4);
    // The kick: the muzzle goes toward the gun's own sights (to the side on the screen, the gun being on its side), and the
    // gun's top does not turn about the barrel.
    expect(deg(back.barrel.angleTo(before.barrel))).toBeGreaterThan(5);
    expect(back.barrel.clone().sub(before.barrel).dot(before.top)).toBeGreaterThan(0);
    const home = at(KILL + 0.3);
    expect(home.slide).toBeCloseTo(0, 6);
    expect(home.trigger).toBe(0);
  });

  it('the `shot` cue draws one flash, one light and one case at his jaw; any other name draws nothing', () => {
    const f = fakeApi(-0.5);
    pistol.hooks!.cue!(f.api, 'other');
    expect(f.fx.muzzleFlash).not.toHaveBeenCalled();
    pistol.hooks!.cue!(f.api, 'shot');
    expect(f.fx.muzzleFlash).toHaveBeenCalledTimes(1);
    expect(f.lights.flash).toHaveBeenCalledTimes(1);
    expect(f.fx.shellCasing).toHaveBeenCalledTimes(1);
    const { at, dir } = f.flashes[0]!;
    expect(at.distanceTo(victimPoint(f.char, 'chin', JAW, new THREE.Vector3()))).toBeLessThan(1e-9);
    expect(dir.y).toBeGreaterThan(0.5);
  });

  it('runs with a stand-in hands layer that has no prop (the core\'s own tests)', () => {
    const f = fakeApi(-0.5);
    (f.api as unknown as { prop: () => undefined }).prop = () => undefined;
    expect(() => {
      pistol.hooks!.begin!(f.api);
      f.key(0.6);
      pistol.hooks!.frame!(f.api, 0.6, 1 / 60);
      pistol.hooks!.frame!(f.api, KILL + 0.02, 1 / 60);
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

/** The real game round one man, with stand-ins for the body, gore, the floor, the player and the hands. */
function game() {
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false, fling: vi.fn(() => true), giveBack: vi.fn(() => true) };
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
  /** What was played, shaken and kicked, with the scene's time when it was. */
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
  const man = (surrendered: boolean) => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.e.yaw = 0;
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
  const start = (s: ReturnType<typeof man>, kind?: ExecId) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, kind);
  };
  return { ctx, o, x, player, hands, props, log, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the pistol scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'a man on his knees' : 'a man on his feet'}: one kill at 0.70 s by execute_pistol, the shot on that frame, free at 1.25 s (S1, S12, S16, S17, B5, B6)`, () => {
      const g = game();
      const s = g.man(surrendered);
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      const health = s.e.health;
      expect(g.start(s, 'pistol')).toBe(true);
      expect(g.x.metrics.id).toBe('pistol');
      // The Ultramag goes into the right hand on the first frame.
      g.frame();
      expect(g.props).toEqual(['pistol:R:true']);
      // Someone shoots at the player all the way through, and for the half second after.
      for (let i = 0; i < Math.round(1.7 * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);
      // One kill, within a frame of 0.70 s, through the damage model as a bullet to the head worth his health + 60.
      expect(kills.length).toBe(1);
      expect(vi.mocked(g.ctx.gore.headshot).mock.calls.map(call => call[3])).toEqual(['burst']);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_pistol');
      expect(d.type).toBe('bullet');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + 60, 6);
      expect(d.dir.y).toBeGreaterThan(0.5);
      expect(g.x.metrics.kills).toBe(1);
      // The shot's sound, kick and shake on the frame of the kill.
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      for (const what of ['ultramag_shot', 'camera.kick(-0.05,0)', 'camera.addTrauma(0.3)']) expect(Math.abs(at(what) - kills[0]!.t), what).toBeLessThan(1e-6);
      // The cues before it, each within a frame of its time.
      expect(at('gear_rustle')).toBeGreaterThanOrEqual(GRAB - 1e-6);
      expect(at('gear_rustle')).toBeLessThan(GRAB + 1 / 60 + 1e-6);
      expect(at('weapon_draw')).toBeGreaterThanOrEqual(0.3 - 1e-6);
      expect(at('weapon_draw')).toBeLessThan(0.3 + 1 / 60 + 1e-6);
      // The player is free at 1.25 s.
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(1.25 - 1e-6);
      expect(ends[0]!).toBeLessThan(1.25 + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }

  it('after the kill the look stops following him: it holds where it was, then is level by release (the core, index.ts)', () => {
    const g = game();
    const s = g.man(false);
    g.run(0.3);
    expect(g.start(s, 'pistol')).toBe(true);
    let killed = false;
    let end = NaN;
    g.ctx.events.on('enemy:killed', () => { killed = true; });
    g.ctx.events.on('execution:end', () => { end = g.player.pitch; });
    for (let i = 0; i < 120 && !killed; i++) g.frame();
    expect(killed).toBe(true);
    const yaw = g.player.yaw, pitch = g.player.pitch;
    // The look was on him, below level (the camera over him, dipped).
    expect(pitch).toBeLessThan(-0.3);
    // His body goes to the floor and off to one side.
    const root = s.e.char.root;
    root.position.y -= 1.4;
    root.position.x += 0.8;
    root.updateMatrixWorld(true);
    g.frame();
    // Not followed: the same look as on the frame of the kill.
    expect(g.player.yaw).toBeCloseTo(yaw, 6);
    expect(g.player.pitch).toBeCloseTo(pitch, 6);
    // Half way to release it is on its way up, and at release it is level, the turn as it was.
    g.run(0.25);
    expect(g.player.pitch).toBeGreaterThan(pitch + 0.1);
    expect(g.player.pitch).toBeLessThan(0);
    g.run(0.5);
    expect(Math.abs(end)).toBeLessThan(1e-6);
    expect(g.player.yaw).toBeCloseTo(yaw, 6);
  });

  it('is offered and accepted for a man with his head on, and not offered for one without (only non-placeholder scenes are picked)', () => {
    const facts: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper' };
    expect(allowedScenes(SCENES, facts).some(sc => sc.id === 'pistol')).toBe(true);
    expect(allowedScenes(SCENES, { ...facts, headWhole: false }).some(sc => sc.id === 'pistol')).toBe(false);

    const g = game();
    const s = g.man(false);
    g.run(0.3);
    expect(g.start(s)).toBe(true);
    expect(SCENES.find(sc => sc.id === g.x.metrics.id)?.placeholder).toBeFalsy();

    const g2 = game();
    const s2 = g2.man(false);
    g2.run(0.3);
    expect(g2.start(s2, 'pistol')).toBe(true);
    expect(g2.x.metrics.id).toBe('pistol');

    const g3 = game();
    const s3 = g3.man(false);
    (s3.e.char.severed as Set<GoreRegion>).add('head');
    g3.run(0.3);
    expect(g3.start(s3, 'pistol')).toBe(false);
    expect(g3.start(s3)).toBe(false);
  });
});

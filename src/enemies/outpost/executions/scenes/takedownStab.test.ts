/**
 * Rear knife takedown A (`takedownStab`, "neck stab"): contract & timeline, reverse-grip (`gripRrev`) socket math
 * against the real Shiv model, dynamic blade shortening (`clipBlade`) & restoration, zero roll/twist outside `turns`
 * and deliberate quarter twist inside `turns`, mouth clamp anchor & non-scarecrow victim posture, and full Outpost
 * execution integration with split `killAt` (0.44) vs `ragdollAt` (0.95) and gentle no-fling ragdoll handoff.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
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
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type HandKey, type SceneApi, type V3 } from '../scene';
import { BLADE_LEN, GUARD_Z, TIP_Z, clipBlade, restoreBlade } from './knife';
import takedownStab, {
  BLADE_IN_WRIST, CLAMP, DRAW, GAP_OUT, GAP_PLUNGE, GAP_TWIST, GAP_WIND, GLIDE_END, GRIP_REV, GUARD_IN_WRIST,
  HOLD_END, KILL, LENGTH, MOUTH_OFF, PLUNGE, PULL_END, RAGDOLL, STAB_OFF, TIP_IN_WRIST, TURNS, TWIST_DELTA_DEG,
  TWIST_END, TWIST_MID, TWIST_POST, TWIST_PRE, TWIST_START, WINDUP, bladeTwist, guardGap, held,
} from './takedownStab';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

function wristOf(k: { at: HandKey['at']; palm: V3; fingers: V3 }): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(v((k.at as { view: V3 }).view), v(k.palm), v(k.fingers), p, q);
  return { p, q };
}

const bladeOf = (q: THREE.Quaternion): THREE.Vector3 => BLADE_IN_WRIST.clone().applyQuaternion(q);

describe('takedownStab: contract, timeline, postures & cues', () => {
  it('is the registry\'s takedownStab, real, rear takedown for back body', () => {
    expect(SCENES.find(s => s.id === 'takedownStab')).toBe(takedownStab);
    expect(takedownStab.placeholder).toBeFalsy();
    expect(takedownStab.takedown).toBe(true);
    expect(takedownStab.bodies).toEqual(['back']);
    expect(takedownStab.framing.back).toEqual({ dist: 0.50, side: -0.06, aim: 'nape', drop: 0 });
  });

  it('keeps the scene contract', () => {
    expect(checkScene(takedownStab, sounds)).toEqual([]);
  });

  it('matches the owner timeline: 1.30 s, killAt 0.44, ragdollAt 0.95, drawAt 1.15, ~20 cm plunge', () => {
    expect(takedownStab.length).toBeCloseTo(LENGTH, 6);
    expect(LENGTH).toBeCloseTo(1.30, 6);
    expect(takedownStab.killAt).toBeCloseTo(KILL, 6);
    expect(KILL).toBeCloseTo(0.44, 6);
    expect(takedownStab.ragdollAt).toBeCloseTo(RAGDOLL, 6);
    expect(RAGDOLL).toBeCloseTo(0.95, 6);
    expect(takedownStab.drawAt).toBeCloseTo(DRAW, 6);
    expect(DRAW).toBeCloseTo(1.15, 6);
    expect(GLIDE_END).toBeCloseTo(0.18, 6);
    expect(CLAMP).toBeCloseTo(0.26, 6);
    expect(WINDUP).toBeCloseTo(0.40, 6);
    expect(PLUNGE).toBeCloseTo(0.46, 6);
    expect(HOLD_END).toBeCloseTo(0.70, 6);
    expect(takedownStab.turns).toEqual(TURNS);
    // Twist window strictly inside turns.
    expect(TWIST_START).toBeGreaterThan(TURNS[0]!.from);
    expect(TWIST_END).toBeLessThan(TURNS[0]!.to);
    expect(TWIST_DELTA_DEG).toBeGreaterThanOrEqual(75);
    expect(TWIST_DELTA_DEG).toBeLessThanOrEqual(95);
    // ~0.20 m straight-down plunge travel.
    const plungeTravel = GAP_WIND - GAP_PLUNGE;
    expect(plungeTravel).toBeGreaterThanOrEqual(0.18);
    expect(plungeTravel).toBeLessThanOrEqual(0.24);
  });

  it('uses reverse grip (`gripRrev`) on the knife prop and hilt pose across right-hand keys', () => {
    expect(takedownStab.props[0]).toEqual({ t: 0.01, prop: 'knife', hand: 'R', show: true, socket: 'gripRrev' });
    for (const k of takedownStab.right) expect(k.pose).toBe(HANDS.hilt);
  });

  it('left hand clamps mouth (`chin`) from CLAMP through PULL_END and withdraws before drawAt', () => {
    const on = takedownStab.left.filter(k => 'on' in k.at);
    expect(on.length).toBeGreaterThanOrEqual(2);
    expect(on[0]!.t).toBeCloseTo(CLAMP, 6);
    expect(on[on.length - 1]!.t).toBeGreaterThanOrEqual(PULL_END - 0.03);
    expect(on[on.length - 1]!.t).toBeLessThanOrEqual(PULL_END);
    for (const k of on) {
      expect(k.at).toEqual({ on: 'chin', off: MOUTH_OFF });
    }
    const lastL = takedownStab.left[takedownStab.left.length - 1]!;
    expect(lastL.t).toBeLessThanOrEqual(DRAW);
    expect((lastL.at as { view: V3 }).view[1]).toBeLessThan(-0.4);
  });

  it('victim stays planted in place (zero pull/lift/yaw) with small flare (never scarecrow arms) and gentle no-fling kill', () => {
    for (const vk of takedownStab.victim) {
      expect(vk.pull ?? 0).toBe(0);
      expect(vk.lift ?? 0).toBe(0);
      expect(vk.yaw ?? 0).toBe(0);
      expect(vk.shape.flare ?? 0).toBeLessThanOrEqual(0.25);
    }
    const k = takedownStab.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.gib).toBeFalsy();
    expect(k.fling).toBeUndefined();
    expect(k.force).toBeLessThanOrEqual(8);
  });

  it('fires all required takedown sounds, wound marks, and blood cues at their keyed beats', () => {
    const has = (t: number, f: (c: Cue) => boolean): boolean =>
      takedownStab.cues.some(c => Math.abs(c.t - t) <= 0.03 && f(c));
    expect(has(0.04, c => 'sound' in c && c.sound === 'ragdoll_rustle')).toBe(true);
    expect(has(0.25, c => 'sound' in c && c.sound === 'exec_takedown_grunt')).toBe(true);
    expect(has(KILL, c => 'sound' in c && c.sound === 'exec_takedown_stab')).toBe(true);
    expect(has(KILL, c => 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(has(KILL, c => 'sound' in c && c.sound === 'blood_spray_short')).toBe(true);
    expect(has(KILL, c => 'mark' in c && c.mark === 'collar')).toBe(true);
    expect(has(KILL, c => 'blood' in c)).toBe(true);
    expect(has(TWIST_MID, c => 'sound' in c && c.sound === 'exec_knife_twist')).toBe(true);
    expect(has(TWIST_MID, c => 'sound' in c && c.sound === 'exec_bleed_gush')).toBe(true);
    expect(has(TWIST_MID, c => 'sound' in c && c.sound === 'exec_takedown_gurgle')).toBe(true);
    expect(has(HOLD_END + 0.02, c => 'sound' in c && c.sound === 'exec_takedown_pull')).toBe(true);
    expect(has(HOLD_END + 0.05, c => 'blood' in c)).toBe(true);
    expect(has(1.06, c => 'sound' in c && c.sound === 'ragdoll_impact_soft')).toBe(true);
  });
});

describe('takedownStab: reverse-grip Shiv socket math & blade clipping', () => {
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

  it('GRIP_REV, GUARD_IN_WRIST, TIP_IN_WRIST, and BLADE_IN_WRIST match the real knife gripRrev socket', () => {
    const grip = model.sockets.gripRrev!;
    expect(grip).toBeDefined();
    expect(GRIP_REV.contact).toEqual([-0.0135, -0.002, 0.004]);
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

  it('clipBlade shortens blade vertices cleanly and restoreBlade resets them', () => {
    const mesh = model.root.children.find(c => (c as THREE.Mesh).isMesh) as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const orig = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) orig[i] = pos.getZ(i);

    const cutZ = GUARD_Z - 0.015;
    clipBlade(model, cutZ);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(cutZ, 6);
    let minZ = Infinity;
    for (let i = 0; i < pos.count; i++) minZ = Math.min(minZ, pos.getZ(i));
    expect(minZ).toBeGreaterThanOrEqual(cutZ - 1e-6);

    restoreBlade(model);
    expect(model.sockets.muzzle!.position.z).toBeCloseTo(TIP_Z, 6);
    for (let i = 0; i < pos.count; i++) expect(pos.getZ(i)).toBeCloseTo(orig[i]!, 6);
  });
});

describe('takedownStab: zero roll outside turns & deliberate quarter twist inside turns', () => {
  it('accumulated twist about the blade outside `turns` stays under 0.5 deg while inside `turns` matches ~82 deg', () => {
    const right = takedownStab.right;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const last = new THREE.Quaternion();
    let outSum = 0, outWorst = 0, inSum = 0, started = false;

    for (let i = 1; i < right.length; i++) {
      const a = right[i - 1]!, b = right[i]!;
      const inside = a.t >= TURNS[0]!.from && b.t <= TURNS[0]!.to;
      for (let s = 0; s <= 20; s++) {
        const u = s / 20;
        const at = v((a.at as { view: V3 }).view).lerp(v((b.at as { view: V3 }).view), u);
        wristFrame(
          at,
          v(a.palm).lerp(v(b.palm), u).normalize(),
          v(a.fingers).lerp(v(b.fingers), u).normalize(),
          p,
          q,
        );
        if (started) {
          const d = last.clone().invert().premultiply(q);
          const bl = bladeOf(q);
          const tw = 2 * Math.atan2(d.x * bl.x + d.y * bl.y + d.z * bl.z, d.w);
          if (inside) inSum += tw;
          else {
            outSum += tw;
            outWorst = Math.max(outWorst, Math.abs(deg(outSum)));
          }
        }
        started = true;
        last.copy(q);
      }
    }
    expect(outWorst).toBeLessThan(0.5);
    expect(Math.abs(deg(inSum))).toBeGreaterThan(75);
    expect(Math.abs(deg(inSum))).toBeLessThan(95);
  });

  it('starts and ends low out of shot before drawAt', () => {
    const y = (k: HandKey): number => (k.at as { view: V3 }).view[1];
    expect(y(takedownStab.right[0]!)).toBeLessThan(-0.4);
    expect(y(takedownStab.right[takedownStab.right.length - 1]!)).toBeLessThan(-0.4);
    expect(takedownStab.right[takedownStab.right.length - 1]!.t).toBeLessThanOrEqual(DRAW);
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
  root.rotation.y = Math.PI; // facing away (-Z)
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(76, 1.6);
  camera.position.set(-0.06, 1.70, 0);
  camera.rotation.x = camPitch;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(76, 1.6);
  viewCamera.updateMatrixWorld(true);
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const L = { position: new THREE.Vector3(-0.08, 0.0, -0.45), quaternion: new THREE.Quaternion() };
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, TIP_Z);
  const prop = { root: new THREE.Group(), sockets: { muzzle }, parts: {} } as unknown as Model;
  const char = { rig, root, bones } as unknown as CharacterInstance;
  const api = {
    ctx: { render: { camera, viewCamera } },
    enemy: { alive: true, yaw: Math.PI },
    char,
    body: 'back',
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
    prop: () => prop,
  } as unknown as SceneApi;
  const keyR = (t: number) => {
    const keys = takedownStab.right;
    let i = keys.length - 1;
    while (i > 0 && keys[i]!.t > t) i--;
    const w = wristOf(keys[i]!);
    R.position.copy(w.p);
    R.quaternion.copy(w.q);
  };
  return { api, R, L, camera, char, muzzle, keyR };
}

describe('takedownStab: frame hook & clipBlade lock', () => {
  it('locks right hand from wind-up through pull-out, clips blade to exact collarbone gap, twists inside turns, and restores blade', () => {
    expect(held(GLIDE_END)).toBe(0);
    expect(held(WINDUP)).toBe(1);
    expect(held(PLUNGE)).toBe(1);
    expect(held(TWIST_MID)).toBe(1);
    expect(held(PULL_END)).toBe(1);
    expect(held(PULL_END + 0.12)).toBe(0);
    expect(guardGap(WINDUP)).toBeCloseTo(GAP_WIND, 6);
    expect(guardGap(PLUNGE)).toBeCloseTo(GAP_PLUNGE, 6);
    expect(guardGap(TWIST_END)).toBeCloseTo(GAP_TWIST, 6);
    expect(guardGap(PULL_END)).toBeCloseTo(GAP_OUT, 6);
    expect(bladeTwist(PLUNGE)).toBeCloseTo(TWIST_PRE, 6);
    expect(bladeTwist(TWIST_END)).toBeCloseTo(TWIST_POST, 6);

    for (const pitch of [-0.1, -0.25, -0.45]) {
      const f = fakeApi(pitch);
      takedownStab.hooks!.begin!(f.api);
      for (const t of [PLUNGE, PLUNGE + 0.016, TWIST_MID, HOLD_END]) {
        f.keyR(t);
        takedownStab.hooks!.frame!(f.api, t, 1 / 60);
        const guardV = GUARD_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position);
        const bladeV = bladeOf(f.R.quaternion);
        const notchV = f.api.toView(victimPoint(f.char, 'core', STAB_OFF, new THREE.Vector3()), new THREE.Vector3());
        const gap = notchV.clone().sub(guardV).dot(bladeV);
        const shownLen = GUARD_Z - f.muzzle.position.z;
        expect(Math.abs(shownLen - gap)).toBeLessThan(0.002);
        expect(shownLen).toBeLessThanOrEqual(BLADE_LEN + 1e-6);
        const tipV = guardV.clone().addScaledVector(bladeV, shownLen);
        expect(tipV.distanceTo(notchV)).toBeLessThan(0.001);
      }
      f.keyR(PULL_END);
      takedownStab.hooks!.frame!(f.api, PULL_END, 1 / 60);
      expect(f.muzzle.position.z).toBeCloseTo(TIP_Z, 5);
      takedownStab.hooks!.end!(f.api, false);
      expect(f.muzzle.position.z).toBeCloseTo(TIP_Z, 5);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Full Outpost execution integration test (split killAt 0.44 vs ragdollAt 0.95)
// ---------------------------------------------------------------------------------------------

function makeCharacter(id: EnemyId): CharacterInstance {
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
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(),
    isFractured: () => false, attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

describe('takedownStab on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  it('rewards & silences at killAt (0.44), holds victim alive until ragdollAt (0.95), deals one no-fling slash kill, and finishes cleanly at 1.30 s', () => {
    const flings: THREE.Vector3[] = [];
    const gore = {
      wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
      downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
      headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
      fling: vi.fn((_c: unknown, imp: THREE.Vector3) => { flings.push(imp.clone()); return true; }),
      giveBack: vi.fn(() => true),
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
    const bloods: number[] = [];
    const spurts: number[] = [];
    let started = -1;
    const ctx = makeCtx({
      gore: gore as unknown as Ctx['gore'],
      characters: { spawn: (id: EnemyId) => makeCharacter(id) } as unknown as Ctx['characters'],
      audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
      physics: physics as unknown as Ctx['physics'],
    });
    (ctx as { fx: unknown }).fx = {
      ...ctx.fx,
      bloodHit: vi.fn(() => { bloods.push(now()); }),
      bloodStab: () => { spurts.push(now()); },
    };
    (ctx as { camera: unknown }).camera = new Proxy({}, { get: (_t, name) => (...a: number[]) => { log.push({ what: `camera.${String(name)}(${a.join(',')})`, t: ctx.time.playerElapsed - started }); } });
    const player = {
      position: new THREE.Vector3(0, 0, 5.4), eye: new THREE.Vector3(0, 1.62, 5.4), velocity: new THREE.Vector3(),
      forward: new THREE.Vector3(0, 0, -1), yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200,
      alive: true, state: 'ground', parked: false, grace: 0, grounded: true, sliding: false, wallRunning: false,
      speed: 0, crouched: false, interceptor: null as unknown,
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
      setProp: (id: string, hand: string, show: boolean, socket?: string) => { props.push(`${id}:${hand}:${show}:${socket ?? ''}`); },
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
    const now = () => ctx.time.playerElapsed - started;

    const squad = o.muster(1, new THREE.Vector3(0, 0, 4));
    const e = o.enlistInto(squad, 'trooper', new THREE.Vector3(0, 0, 4))!;
    e.yaw = Math.PI; // facing away (-Z)
    const s = o.soldierOf(e)!;
    const startPos = e.position.clone();
    for (let i = 0; i < 12; i++) frame();

    const kills: { t: number; k: KillEvent }[] = [];
    const ends: number[] = [];
    ctx.events.on('enemy:killed', k => kills.push({ t: now(), k }));
    ctx.events.on('execution:end', () => ends.push(now()));

    started = ctx.time.playerElapsed;
    expect(x.startOn(s, 'takedownStab')).toBe(true);
    expect(x.metrics.id).toBe('takedownStab');
    const hp0 = player.health;
    frame();
    expect(props).toEqual(['knife:R:true:gripRrev']);

    // Run to t = 0.50 s (past killAt 0.44, before ragdollAt 0.95): rewarded, still alive, root stationary.
    while (now() < 0.50) frame();
    expect(player.health).toBeGreaterThan(hp0);
    expect(e.alive).toBe(true);
    expect(kills.length).toBe(0);
    expect(e.position.distanceTo(startPos)).toBeLessThan(1e-6);

    // Run through LENGTH + 0.1 s.
    while (now() < LENGTH + 0.1) frame();
    expect(kills.length).toBe(1);
    expect(kills[0]!.t).toBeGreaterThanOrEqual(RAGDOLL - 1e-6);
    expect(kills[0]!.t).toBeLessThan(RAGDOLL + 1 / 60 + 1e-6);
    expect(kills[0]!.k.damage.source).toBe('execute_takedownStab');
    expect(kills[0]!.k.damage.type).toBe('slash');
    expect(flings.length).toBe(0);
    expect(spurts).toHaveLength(2);
    expect(Math.abs(spurts[0]! - KILL)).toBeLessThanOrEqual(1 / 60 + 1e-6);
    expect(guardGap(spurts[1]! - 1 / 60)).toBeLessThan(BLADE_LEN);
    expect(guardGap(spurts[1]!)).toBeGreaterThanOrEqual(BLADE_LEN);
    expect(bloods.some(t => Math.abs(t - KILL) <= 1 / 60 + 1e-6)).toBe(true);
    expect(bloods.some(t => Math.abs(t - (HOLD_END + 0.05)) <= 1 / 60 + 1e-6)).toBe(true);

    const at = (what: string): number => log.find(l => l.what === what)?.t ?? NaN;
    expect(at('exec_takedown_grunt')).toBeCloseTo(0.25, 1);
    expect(at('exec_takedown_stab')).toBeCloseTo(KILL, 1);
    expect(at('exec_knife_twist')).toBeCloseTo(TWIST_MID, 1);
    expect(at('exec_takedown_gurgle')).toBeCloseTo(TWIST_MID + 0.02, 1);
    expect(at('exec_takedown_pull')).toBeCloseTo(HOLD_END + 0.02, 1);
    expect(at('ragdoll_impact_soft')).toBeCloseTo(1.06, 1);

    expect(ends.length).toBe(1);
    expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
    expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
    expect(player.parked).toBe(false);
    expect(hands.owns).toBe(false);
  });
});

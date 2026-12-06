/**
 * Rear knife takedown B — "throat slit" (`takedownSlit`): scene contract, forward-grip (`gripR`) Shiv socket math
 * against the real model, zero twist/roll about the blade, forehead clamp & throat-tracking frame hook, `cutLine` +
 * forward/downward `throatSpray` hooks, anti-scarecrow posture limits, split `killAt` (0.56) / `ragdollAt` (1.00)
 * lifecycle, and full integration on the real Outpost execution engine.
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
import takedownSlit, {
  AROUND, BLADE_IN_WRIST, BROW_OFF, CUT_NORMAL, DRAW, GLIDE, GRAB, GRIP, GUARD_IN_WRIST, GUARD_Z,
  KILL, LENGTH, PLACE, RAGDOLL, SLIT_CONTACT_OFF, SLIT_END, SPRAY_DIR, TIP_IN_WRIST, TIP_Z, WINDUP,
  held, tipOffset,
} from './takedownSlit';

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

describe('takedownSlit: contract, timings & choreography data', () => {
  it('is registered as a real rear takedown scene for back body with behind-left-shoulder framing', () => {
    expect(SCENES.find(s => s.id === 'takedownSlit')).toBe(takedownSlit);
    expect(takedownSlit.placeholder).toBeFalsy();
    expect(takedownSlit.takedown).toBe(true);
    expect(takedownSlit.bodies).toEqual(['back']);
    expect(takedownSlit.framing.back).toBeDefined();
    expect(takedownSlit.framing.back!.dist).toBeCloseTo(0.45, 4);
    expect(takedownSlit.framing.back!.side).toBeCloseTo(-0.18, 4);
    expect(takedownSlit.framing.back!.aim).toBe('throat');
  });

  it('passes checkScene contract validation cleanly', () => {
    expect(checkScene(takedownSlit, sounds)).toEqual([]);
  });

  it('matches owner timeline: 1.40 s total, killAt 0.56, ragdollAt 1.00, drawAt 1.24, slit 0.48–0.62', () => {
    expect(takedownSlit.length).toBeCloseTo(1.40, 6);
    expect(takedownSlit.killAt).toBeCloseTo(0.56, 6);
    expect(takedownSlit.ragdollAt).toBeCloseTo(1.00, 6);
    expect(takedownSlit.drawAt).toBeCloseTo(1.24, 6);
    expect(GLIDE).toBeCloseTo(0.18, 6);
    expect(GRAB).toBeCloseTo(0.30, 6);
    expect(WINDUP).toBeCloseTo(0.48, 6);
    expect(SLIT_END).toBeCloseTo(0.62, 6);
    expect(takedownSlit.tail ?? 0).toBe(0);
  });

  it('uses forward grip (default gripR, t > 0), hilt pose on right hand, and anchored forehead clamp on left hand', () => {
    expect(takedownSlit.props[0]).toEqual({ t: 0.01, prop: 'knife', hand: 'R', show: true });
    for (const k of takedownSlit.right) expect(k.pose).toBe(HANDS.hilt);

    const on = takedownSlit.left.filter(k => 'on' in k.at);
    expect(on.length).toBeGreaterThanOrEqual(2);
    expect(on[0]!.t).toBeCloseTo(GRAB, 6);
    expect(on[on.length - 1]!.t).toBeCloseTo(RAGDOLL - 0.04, 6);
    for (const k of on) {
      expect((k.at as { on: string; off?: V3 }).on).toBe('head');
      expect((k.at as { on: string; off?: V3 }).off).toEqual(BROW_OFF);
    }
    const lastL = takedownSlit.left[takedownSlit.left.length - 1]!;
    expect(lastL.t).toBeLessThanOrEqual(DRAW);
    expect((lastL.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
  });

  it('pulls head back ~30 deg, clutches throat, buckles knees down & left, and never flares arms like a scarecrow', () => {
    const atGrab = takedownSlit.victim.find(k => Math.abs(k.t - GRAB) < 1e-6)!;
    const atBuckle = takedownSlit.victim[takedownSlit.victim.length - 1]!;
    expect(atGrab.shape.head).toBeLessThanOrEqual(-0.5);
    expect(atBuckle.shape.drop).toBeGreaterThanOrEqual(0.12);
    expect(atBuckle.shape.sway).toBeGreaterThan(0);
    expect(atBuckle.shape.roll).toBeLessThan(-0.15);
    for (const k of takedownSlit.victim) {
      expect(k.shape.flare ?? 0).toBeLessThanOrEqual(0.15);
      expect(k.pull ?? 0).toBe(0);
      expect(k.lift ?? 0).toBe(0);
    }
  });

  it('has gentle sideways slump kill with no fling and all spec audio/gore cues', () => {
    const k = takedownSlit.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.gib).toBeFalsy();
    expect(k.fling).toBeUndefined();
    expect(k.force).toBeLessThanOrEqual(10);

    const has = (f: (c: Cue) => boolean): boolean => takedownSlit.cues.some(f);
    expect(has(c => 'sound' in c && c.sound === 'ragdoll_rustle' && c.t <= GLIDE)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'exec_takedown_gasp' && c.t >= 0.15 && c.t <= GRAB)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'katana_tap' && c.t >= GRAB && c.t <= WINDUP)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'exec_takedown_slit' && c.t >= WINDUP && c.t <= SLIT_END)).toBe(true);
    expect(has(c => 'call' in c && c.call === 'cut' && c.t >= WINDUP && c.t <= SLIT_END)).toBe(true);
    expect(has(c => 'call' in c && c.call === 'spray' && Math.abs(c.t - KILL) < 1e-6)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'exec_takedown_gurgle' && c.t >= SLIT_END && c.t <= RAGDOLL)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'exec_bleed_gush' && c.t >= SLIT_END && c.t <= RAGDOLL)).toBe(true);
    expect(has(c => 'sound' in c && c.sound === 'ragdoll_impact_soft' && c.t >= RAGDOLL && c.t <= LENGTH)).toBe(true);
  });
});

describe('takedownSlit: forward grip socket math against real Shiv model', () => {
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

  it('matches real Shiv gripR socket, guard, tip, and blade axis', () => {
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
});

describe('takedownSlit: zero roll/twist about the blade on right hand', () => {
  const right = takedownSlit.right;

  it('every right-hand key turns strictly about one fixed axis perpendicular to the blade', () => {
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

  it('accumulated twist about the blade stays under 0.5 degrees across interpolated frames', () => {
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

  it('starts and ends low off screen by drawAt', () => {
    const y = (k: HandKey): number => (k.at as { view: V3 }).view[1];
    expect(y(right[0]!)).toBeLessThan(-0.4);
    expect(y(right[right.length - 1]!)).toBeLessThan(-0.4);
    expect(right[right.length - 1]!.t).toBeLessThanOrEqual(DRAW);
  });
});

describe('takedownSlit: hooks (throat tracking, cutLine, forward/downward throatSpray)', () => {
  function fakeApi() {
    const rig = rigFor(archetypeById('trooper'));
    const root = new THREE.Group();
    const bones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      bones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
    });
    root.position.set(0, 0, 4);
    root.rotation.y = Math.PI;
    root.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(78, 1.6);
    camera.position.set(-0.12, 1.6, 4.45);
    camera.lookAt(0, 1.55, 3.93);
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const viewCamera = new THREE.PerspectiveCamera(78, 1.6);
    viewCamera.updateMatrixWorld(true);
    const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const L = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const char = { rig, root, bones } as unknown as CharacterInstance;
    const cutLine = vi.fn();
    const throatSpray = vi.fn();
    const api = {
      ctx: { render: { camera, viewCamera } },
      enemy: { alive: true, yaw: Math.PI },
      char,
      body: 'back',
      toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
      hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
      cutLine,
      throatSpray,
    } as unknown as SceneApi;
    return { api, R, L, char, cutLine, throatSpray };
  }

  it('tracks blade tip cleanly around right side of neck, lands at SLIT_CONTACT_OFF at WINDUP, and follows through past right side', () => {
    expect(held(0.25)).toBe(0);
    expect(held(AROUND)).toBe(1);
    expect(held(PLACE)).toBe(1);
    expect(held(WINDUP)).toBe(1);
    expect(held(KILL)).toBe(1);
    expect(held(SLIT_END)).toBe(1);
    expect(held(SLIT_END + 0.2)).toBe(0);

    const oAround = tipOffset(AROUND, new THREE.Vector3());
    const oWind = tipOffset(WINDUP, new THREE.Vector3());
    const oEnd = tipOffset(SLIT_END, new THREE.Vector3());
    // Clear outside right side of neck & forward before sliding across throat.
    expect(oAround.x).toBeLessThan(-0.08);
    expect(oAround.z).toBeGreaterThan(0.06);
    // At WINDUP: tip rests on far (his left) side of throat matching SLIT_CONTACT_OFF.
    expect(oWind.x).toBeCloseTo(SLIT_CONTACT_OFF[0], 5);
    expect(oWind.y).toBeCloseTo(SLIT_CONTACT_OFF[1], 5);
    expect(oWind.z).toBeCloseTo(SLIT_CONTACT_OFF[2], 5);
    // At SLIT_END: tip has drawn across his throat and ~15 cm past his -0.06 right neck edge.
    expect(oEnd.x).toBeLessThanOrEqual(-0.20);

    const f = fakeApi();
    takedownSlit.hooks!.begin!(f.api);
    const w = wristOf(takedownSlit.right[5]!);
    f.R.position.copy(w.p);
    f.R.quaternion.copy(w.q);
    takedownSlit.hooks!.frame!(f.api, WINDUP, 1 / 60);
    const tipV = TIP_IN_WRIST.clone().applyQuaternion(f.R.quaternion).add(f.R.position);
    const targetV = f.api.toView(victimPoint(f.char, 'throat', SLIT_CONTACT_OFF, new THREE.Vector3()), new THREE.Vector3());
    expect(tipV.distanceTo(targetV)).toBeLessThan(0.001);
  });

  it('calls cutLine on throat and throatSpray forward (+Z) and downward (-Y) away from camera', () => {
    const f = fakeApi();
    takedownSlit.hooks!.cue!(f.api, 'cut');
    expect(f.cutLine).toHaveBeenCalledTimes(1);
    expect(f.cutLine).toHaveBeenCalledWith({ at: 'throat', normal: CUT_NORMAL });
    expect(Math.hypot(CUT_NORMAL[0], CUT_NORMAL[1], CUT_NORMAL[2])).toBeCloseTo(1, 5);

    takedownSlit.hooks!.cue!(f.api, 'spray');
    expect(f.throatSpray).toHaveBeenCalledTimes(1);
    expect(f.throatSpray).toHaveBeenCalledWith(SPRAY_DIR);
    // In victim body axes: +Z is his front (away from camera behind him), -Y is downward.
    expect(SPRAY_DIR[2]).toBeGreaterThan(0.7);
    expect(SPRAY_DIR[1]).toBeLessThan(-0.2);
  });
});

// ---------------------------------------------------------------------------------------------
// Full Outpost integration test on real EnemyManager, Outpost, and Executions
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
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(),
    setFrost: vi.fn(), isFractured: () => false, attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

describe('takedownSlit on the real Outpost execution engine', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  it('glides behind left shoulder, keeps victim stationary, rewards at 0.56, sprays forward/down away from camera, ragdolls cleanly at 1.00 with no fling, frees at 1.40', () => {
    const flings: THREE.Vector3[] = [];
    const sprays: { dir: THREE.Vector3; vaporize?: boolean }[] = [];
    const cutLines: { point: THREE.Vector3; normal: THREE.Vector3; glow?: boolean }[] = [];
    const gore = {
      wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false),
      downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(),
      headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
      fling: vi.fn((_c: unknown, imp: THREE.Vector3) => { flings.push(imp.clone()); return true; }),
      giveBack: vi.fn(() => true),
      throatSpray: vi.fn((_c: unknown, dir: THREE.Vector3, opts?: { vaporize?: boolean }) => { sprays.push({ dir: dir.clone(), vaporize: opts?.vaporize }); }),
      cutLine: vi.fn((_c: unknown, point: THREE.Vector3, normal: THREE.Vector3, glow?: boolean) => { cutLines.push({ point: point.clone(), normal: normal.clone(), glow }); }),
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
    const player = {
      position: new THREE.Vector3(0, 0, 5.6), eye: new THREE.Vector3(0, 1.62, 5.6), velocity: new THREE.Vector3(),
      forward: new THREE.Vector3(0, 0, -1), yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200,
      alive: true, state: 'ground', parked: false, grace: 0, grounded: true, sliding: false, wallRunning: false,
      speed: 0, crouched: false, interceptor: null as unknown,
      park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
      unpark(g: number) { player.parked = false; player.grace = g; },
      carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
      teleport(at: THREE.Vector3) { player.position.copy(at); player.eye.copy(at); player.eye.y += 1.62; },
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
    (ctx as { weapons: unknown }).weapons = { current: 'smg', fitted: new Set(), setHolstered: vi.fn(), meleeHold: null as unknown };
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

    const victimStart = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, victimStart.clone());
    const e = o.enlistInto(squad, 'trooper', victimStart.clone())!;
    e.yaw = Math.PI; // facing -Z (away from player at +Z)
    const s = o.soldierOf(e)!;
    run(0.2);

    const kills: { t: number; k: KillEvent }[] = [];
    const ends: number[] = [];
    ctx.events.on('enemy:killed', k => kills.push({ t: ctx.time.playerElapsed - started, k }));
    ctx.events.on('execution:end', () => ends.push(ctx.time.playerElapsed - started));

    started = ctx.time.playerElapsed;
    expect(x.startOn(s, 'takedownSlit')).toBe(true);
    expect(x.metrics.id).toBe('takedownSlit');

    // Run to 0.25 s (past GLIDE): player at (-0.18, 0, 4.45), victim still stationary at (0, 0, 4) facing -Z.
    run(0.25);
    expect(props[0]).toBe('knife:R:true');
    expect(player.position.x).toBeCloseTo(-0.18, 3);
    expect(player.position.z).toBeCloseTo(4.45, 3);
    expect(e.position.distanceTo(victimStart)).toBeLessThan(1e-6);
    expect(e.yaw).toBeCloseTo(Math.PI, 6);

    // Run to 0.65 s (past killAt 0.56, before ragdollAt 1.00): rewarded, still alive, cutLine + throatSpray fired!
    const hpBeforeKill = player.health;
    run(0.40);
    expect(player.health).toBeGreaterThan(hpBeforeKill);
    expect(e.alive).toBe(true);
    expect(kills.length).toBe(0);
    expect(cutLines.length).toBe(1);
    expect(cutLines[0]!.glow).toBe(false);
    expect(sprays.length).toBe(1);
    expect(sprays[0]!.vaporize).toBe(false);
    // Victim faces -Z, player is at +Z: world spray dir must point -Z (away from camera!) and -Y (downward!).
    expect(sprays[0]!.dir.z).toBeLessThan(-0.8);
    expect(sprays[0]!.dir.y).toBeLessThan(-0.2);

    // Finish scene past 1.40 s.
    run(1.0);
    expect(kills.length).toBe(1);
    expect(kills[0]!.t).toBeGreaterThanOrEqual(RAGDOLL - 1e-6);
    expect(kills[0]!.t).toBeLessThan(RAGDOLL + 1 / 60 + 1e-6);
    expect(kills[0]!.k.damage.source).toBe('execute_takedownSlit');
    expect(kills[0]!.k.damage.type).toBe('slash');
    expect(kills[0]!.k.damage.region).toBe('chest');
    expect(flings.length).toBe(0);
    expect(ends.length).toBe(1);
    expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
    expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
    expect(player.parked).toBe(false);
    expect(hands.owns).toBe(false);

    // Every audio beat played at its keyed moment.
    const played = (id: string) => log.some(l => l.what === id);
    for (const id of ['ragdoll_rustle', 'exec_takedown_gasp', 'katana_tap', 'exec_takedown_slit', 'blood_spray_short', 'exec_takedown_gurgle', 'exec_bleed_gush', 'ragdoll_impact_soft']) {
      expect(played(id)).toBe(true);
    }
  });
});

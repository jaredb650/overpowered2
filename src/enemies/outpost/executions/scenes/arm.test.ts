/**
 * The arm rip execution (stage C3, build plan section 6 "Stage C3: arm" and "All scenes"): its times, R1 arm selection &
 * mirroring, R2 sever at 0.55 s, R3 real held severed arm (wrist within 2 cm of fist, >= 0.20 m from camera), R4 melee
 * head kill at 1.05 s with 3.5 m/s sideways throw and intact head, R5 release at 1.25 s, and full Outpost integration.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { checkScene, type Cue, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import arm, {
  BRACE,
  CLUB_MIN_CAM,
  DRAW,
  GRAB,
  KILL,
  KILL_MAIN,
  KILL_MIRROR,
  LENGTH,
  RAISE,
  RIP,
  SNAP,
  THROW,
  armMetrics,
} from './arm';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

function wristOf(k: HandKey): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const at = 'view' in k.at ? v(k.at.view) : new THREE.Vector3(0.15, -0.1, -0.45);
  wristFrame(at, v(k.palm), v(k.fingers), p, q);
  return { p, q };
}

describe('the arm scene: its numbers and contract', () => {
  it('is the registry\'s arm, real, for stand and kneel (plus cower/panic via body)', () => {
    expect(SCENES.find(s => s.id === 'arm')).toBe(arm);
    expect(arm.placeholder).toBeFalsy();
    expect(arm.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(arm, sounds)).toEqual([]);
  });

  it('1.60 s, rip at 0.55, kill at 1.05, throw at 1.25, gun back from 1.45 (S1)', () => {
    expect(arm.length).toBeCloseTo(1.6, 6);
    expect(LENGTH).toBeCloseTo(1.6, 6);
    expect(RIP).toBeCloseTo(0.55, 6);
    expect(arm.killAt).toBeCloseTo(1.05, 6);
    expect(KILL).toBeCloseTo(1.05, 6);
    expect(THROW).toBeCloseTo(1.25, 6);
    expect(arm.drawAt).toBeCloseTo(1.45, 6);
    expect(DRAW).toBeCloseTo(1.45, 6);
    expect(arm.tail ?? 0).toBe(0);
  });

  it('R1: offered when either arm is intact, not offered when both arms are gone', () => {
    const base: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: false, armL: false, lane: false, weapon: 'smg', type: 'trooper' };
    expect(arm.allowed!({ ...base, armR: true, armL: true })).toBe(true);
    expect(arm.allowed!({ ...base, armR: true, armL: false })).toBe(true);
    expect(arm.allowed!({ ...base, armR: false, armL: true })).toBe(true);
    expect(arm.allowed!({ ...base, armR: false, armL: false })).toBe(false);
  });

  it('cues match the beat table: grab, brace scream, bone_snap, rip, swing, kill smash + shake 0.4, throw (S16, R2, R4)', () => {
    const at = (t: number): Cue[] => arm.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    expect(at(GRAB).some(c => 'sound' in c && c.sound === 'gear_rustle')).toBe(true);
    expect(at(BRACE).some(c => 'sound' in c && c.sound === 'vox_scream')).toBe(true);
    expect(at(SNAP).some(c => 'sound' in c && c.sound === 'bone_snap')).toBe(true);
    expect(at(RIP).some(c => 'call' in c && c.call === 'rip')).toBe(true);
    expect(at(RIP).some(c => 'sound' in c && c.sound === 'limb_rip')).toBe(true);
    expect(at(RIP).some(c => 'blood' in c)).toBe(true);
    expect(at(RAISE).some(c => 'sound' in c && c.sound === 'sword_swing' && c.pitch === 0.7)).toBe(true);
    expect(at(KILL).some(c => 'call' in c && c.call === 'strike')).toBe(true);
    expect(at(KILL).some(c => 'sound' in c && c.sound === 'hit_punch')).toBe(true);
    expect(at(KILL).some(c => 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(at(KILL).some(c => 'shake' in c && c.shake === 0.4)).toBe(true);
    expect(at(THROW).some(c => 'call' in c && c.call === 'throw')).toBe(true);
  });

  it('R4: kill is melee to the head (keeps head intact), health + 60, thrown 3.5 m/s sideways', () => {
    for (const [spec, sign] of [
      [KILL_MAIN, -1],
      [KILL_MIRROR, 1],
    ] as const) {
      expect(spec.type).toBe('melee');
      expect(spec.region).toBe('head');
      expect(spec.over).toBe(60);
      expect(spec.gib).toBeFalsy();
      expect(spec.fling?.speed).toBeCloseTo(3.5, 6);
      expect(spec.fling?.dir[0]).toBe(sign);
    }
    expect(arm.kill).toBe(KILL_MAIN);
  });

  it('both hands start and end low out of shot before drawAt (S5)', () => {
    for (const track of [arm.left, arm.right]) {
      expect((track[0]!.at as { view: V3 }).view[1]).toBeLessThan(-0.4);
      expect((track[track.length - 1]!.at as { view: V3 }).view[1]).toBeLessThan(-0.4);
      expect(track[track.length - 1]!.t).toBeLessThanOrEqual(arm.drawAt);
    }
  });
});

/** Stand-in API with a synthetic two-body LooseLimb rig that mimics `Rag.drive()` bone updates accurately. */
function fakeApi(severedAlready: GoreRegion[] = []) {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -0.62);
  root.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(80, 1.6);
  camera.position.set(0, 1.72, 0);
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
  viewCamera.updateMatrixWorld(true);

  const L = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const heldTargets: (THREE.Vector3 | null)[] = [];
  const releaseVels: THREE.Vector3[] = [];
  const severedCalls: GoreRegion[] = [];
  const killCalls: unknown[] = [];

  // Synthetic LooseLimb handle whose `rag.drive()` updates piece bones from the two rigid bodies, matching `src/gore/rag.ts`.
  const makeLoose = (upperBone: number, foreBone: number, handBone: number) => {
    const pieceRoot = new THREE.Group();
    const pieceBones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      pieceBones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? pieceBones[def.parent]! : pieceRoot).add(pieceBones[i]!);
    });
    const mkBody = () => {
      const pos = new THREE.Vector3();
      const rot = new THREE.Quaternion();
      const lv = new THREE.Vector3();
      const av = new THREE.Vector3();
      return {
        pos, rot, lv, av,
        translation: () => pos,
        setTranslation: (v: { x: number; y: number; z: number }) => pos.set(v.x, v.y, v.z),
        setRotation: (q: { x: number; y: number; z: number; w: number }) => rot.set(q.x, q.y, q.z, q.w),
        setLinvel: (v: { x: number; y: number; z: number }) => lv.set(v.x, v.y, v.z),
        setAngvel: (v: { x: number; y: number; z: number }) => av.set(v.x, v.y, v.z),
      };
    };
    const upper = { bone: upperBone, body: mkBody() };
    const fore = { bone: foreBone, body: mkBody() };
    const parts = [upper, fore];
    const rag = {
      parts,
      poseFresh: false,
      partFor: (b: number) => (b === upperBone ? upper : fore),
      drive() {
        // Place upperArm bone at upper.body.pos/rot, then set foreArm local rotation so world rot = fore.body.rot.
        pieceRoot.position.set(0, 0, 0);
        pieceRoot.quaternion.identity();
        pieceRoot.updateMatrixWorld(true);
        const parent = pieceBones[upperBone]!.parent!;
        const parentPos = new THREE.Vector3().setFromMatrixPosition(parent.matrixWorld);
        pieceRoot.position.copy(upper.body.pos).sub(parentPos);
        pieceBones[upperBone]!.position.set(0, 0, 0);
        pieceBones[upperBone]!.quaternion.copy(upper.body.rot);
        pieceBones[foreBone]!.quaternion.copy(upper.body.rot).invert().multiply(fore.body.rot);
        pieceRoot.updateMatrixWorld(true);
        // Verify handBone exists for completeness.
        void pieceBones[handBone];
      },
    };
    return { piece: { root: pieceRoot, bones: pieceBones }, rag, upper, fore };
  };

  const severedSet = new Set<GoreRegion>(severedAlready);
  const char = {
    rig, root, bones, severed: severedSet,
    anim: { scriptPosture: vi.fn() },
  } as unknown as CharacterInstance;

  let activeLimb: { kind: 'limb'; bone: number; handle: unknown } | null = null;
  let lastLoose: ReturnType<typeof makeLoose> | null = null;

  const api = {
    ctx: { render: { camera, viewCamera }, viewmodel: { execHands: { L: { pose: new Float32Array(20) }, R: { pose: new Float32Array(20) } } } },
    enemy: { alive: true, yaw: 0 },
    char,
    body: 'stand',
    get limb() {
      return activeLimb;
    },
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    point: (name: string, out: THREE.Vector3) => {
      const b = name === 'head' ? HB.head : HB.chest;
      return out.setFromMatrixPosition(bones[b]!.matrixWorld);
    },
    hand: (s: 'L' | 'R') => (s === 'L' ? L : R),
    sever: (region: GoreRegion) => {
      severedCalls.push(region);
      severedSet.add(region);
      const isRight = region === 'armR';
      lastLoose = makeLoose(isRight ? HB.upperArmR : HB.upperArmL, isRight ? HB.foreArmR : HB.foreArmL, isRight ? HB.handR : HB.handL);
      activeLimb = { kind: 'limb', bone: isRight ? HB.upperArmR : HB.upperArmL, handle: lastLoose };
    },
    holdLimb: (at: THREE.Vector3 | null, releaseVelocity?: THREE.Vector3) => {
      heldTargets.push(at ? at.clone() : null);
      if (!at && releaseVelocity) releaseVels.push(releaseVelocity.clone());
    },
    killNow: (spec: unknown) => {
      killCalls.push(spec);
      (api.enemy as { alive: boolean }).alive = false;
    },
  } as unknown as SceneApi;

  const setKeys = (t: number): void => {
    const sample = (keys: readonly HandKey[], out: { position: THREE.Vector3; quaternion: THREE.Quaternion }) => {
      let i = keys.length - 1;
      while (i > 0 && keys[i]!.t > t) i--;
      const w = wristOf(keys[i]!);
      out.position.copy(w.p);
      out.quaternion.copy(w.q);
    };
    sample(arm.left, L);
    sample(arm.right, R);
  };

  return { api, L, R, camera, heldTargets, releaseVels, severedCalls, killCalls, setKeys, getLoose: () => lastLoose };
}

describe('the arm scene: hooks, held severed arm, and mirroring (R1, R2, R3, R5)', () => {
  for (const mirrored of [false, true]) {
    it(`${mirrored ? 'mirrored (armL already gone -> rips armR)' : 'default (rips armL)'}: holds wrist within 2 cm, >= 0.20 m from camera, releases with speed`, () => {
      const f = fakeApi(mirrored ? ['armL'] : []);
      arm.hooks!.begin!(f.api);
      expect(armMetrics.mirror).toBe(mirrored);
      expect(armMetrics.region).toBe(mirrored ? 'armR' : 'armL');

      // Step through RIP -> THROW at 60 Hz.
      let ripped = false;
      let struck = false;
      let thrown = false;
      for (let t = 0; t <= LENGTH; t += 1 / 60) {
        if (!ripped && t >= RIP) {
          arm.hooks!.cue!(f.api, 'rip');
          ripped = true;
          expect(f.severedCalls).toEqual([mirrored ? 'armR' : 'armL']);
          expect(f.api.limb?.bone).toBe(mirrored ? HB.foreArmR : HB.foreArmL);
        }
        if (!struck && t >= KILL) {
          arm.hooks!.cue!(f.api, 'strike');
          struck = true;
        }
        if (!thrown && t >= THROW) {
          arm.hooks!.cue!(f.api, 'throw');
          thrown = true;
        }
        f.setKeys(t);
        arm.hooks!.frame!(f.api, t, 1 / 60);
      }
      arm.hooks!.end!(f.api, false);

      // R3: held every frame from RIP to THROW, wrist error < 2 cm, camera clearance >= 0.20 m.
      expect(armMetrics.heldFrames).toBeGreaterThanOrEqual(40);
      expect(armMetrics.wristErrCm).toBeLessThan(0.5);
      expect(armMetrics.limbCamNearest).toBeGreaterThanOrEqual(0.2);
      expect(armMetrics.limbCamNearest).toBeGreaterThanOrEqual(CLUB_MIN_CAM - 0.04);

      // R5: released once at THROW with non-zero velocity.
      expect(armMetrics.released).toBe(true);
      expect(f.heldTargets.filter(x => x === null).length).toBe(1);
      expect(f.releaseVels.length).toBe(1);
      expect(f.releaseVels[0]!.length()).toBeGreaterThan(2);

      // Mirrored mode triggers KILL_MIRROR via `strike` cue; default mode leaves kill to `sc.kill` (`KILL_MAIN`).
      if (mirrored) expect(f.killCalls).toEqual([KILL_MIRROR]);
      else expect(f.killCalls).toEqual([]);
    });
  }

  it('runs cleanly when `api.limb` is absent (no Rapier stand-in tests)', () => {
    const f = fakeApi();
    f.api.sever = vi.fn(); // leaves api.limb null
    expect(() => {
      arm.hooks!.begin!(f.api);
      arm.hooks!.cue!(f.api, 'rip');
      f.setKeys(0.8);
      arm.hooks!.frame!(f.api, 0.8, 1 / 60);
      arm.hooks!.cue!(f.api, 'throw');
      arm.hooks!.end!(f.api, false);
    }).not.toThrow();
    expect(f.api.sever).toHaveBeenCalledWith('armL');
    // Still satisfies the hold/release contract even when limb handle is null.
    const palm = palmOf(f.R.position, f.R.quaternion, new THREE.Vector3());
    expect(palm.length()).toBeGreaterThan(0);
    expect(f.heldTargets.length).toBeGreaterThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------------------------
// Full scene on the real EnemyManager, Outpost and damage model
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
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(),
    setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(),
    setFrost: vi.fn(), isFractured: () => false, attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

function game() {
  const severedRegions: { region: GoreRegion; t: number }[] = [];
  const holdCalls: { target: THREE.Vector3 | null; t: number }[] = [];
  let started = -1;
  const ctxRef: { time?: { playerElapsed: number } } = {};
  const gore = {
    wound: vi.fn(() => false),
    headPellets: vi.fn(() => 1),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => {
      (char.severed as Set<GoreRegion>).add(region);
      severedRegions.push({ region, t: (ctxRef.time?.playerElapsed ?? 0) - started });
      return { limb: { kind: 'limb', bone: region === 'armR' ? HB.upperArmR : HB.upperArmL, handle: {} } };
    }),
    holdPart: vi.fn((_hit: unknown, target: THREE.Vector3 | null) => {
      holdCalls.push({ target: target ? target.clone() : null, t: (ctxRef.time?.playerElapsed ?? 0) - started });
    }),
    knockdown: vi.fn(() => false), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(),
    collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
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
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  ctxRef.time = ctx.time;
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
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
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
    return x.startOn(s, 'arm');
  };
  return { ctx, o, x, player, hands, gore, log, severedRegions, holdCalls, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the arm scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: severs armL at 0.55 s, kills at 1.05 s by execute_arm (melee/head), releases at 1.25 s, free at 1.60 s (S1, S12, S16, S17, R2, R4, R5)`, () => {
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

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('arm');
      // Incoming fire throughout the scene and the 0.5 s grace after release deals zero damage.
      for (let i = 0; i < Math.round(2.05 * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);

      // R2: armL severed at 0.55 s.
      expect(g.severedRegions.length).toBe(1);
      expect(g.severedRegions[0]!.region).toBe('armL');
      expect(g.severedRegions[0]!.t).toBeGreaterThanOrEqual(RIP - 1e-6);
      expect(g.severedRegions[0]!.t).toBeLessThan(RIP + 1 / 60 + 1e-6);

      // R3/R5: held every frame after RIP and released at THROW.
      expect(g.holdCalls.filter(h => h.target !== null).length).toBeGreaterThanOrEqual(35);
      const rel = g.holdCalls.find(h => h.target === null);
      expect(rel).toBeDefined();
      expect(rel!.t).toBeGreaterThanOrEqual(THROW - 1e-6);
      expect(rel!.t).toBeLessThan(THROW + 1 / 60 + 1e-6);

      // R4: one kill at 1.05 s via execute_arm, melee to head (keeping head intact).
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_arm');
      expect(d.type).toBe('melee');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + 60, 6);
      expect(g.gore.headshot).not.toHaveBeenCalled();
      expect(g.gore.ragdoll).toHaveBeenCalledTimes(1);
      expect(g.gore.fling).toHaveBeenCalledTimes(1);
      expect(g.x.metrics.kills).toBe(1);

      // Key sounds & shake on their exact frames (S16).
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(Math.abs(at('bone_snap') - SNAP)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('limb_rip') - RIP)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('hit_punch') - kills[0]!.t)).toBeLessThan(1e-6);
      expect(Math.abs(at('bone_crack') - kills[0]!.t)).toBeLessThan(1e-6);
      expect(Math.abs(at('camera.addTrauma(0.4)') - kills[0]!.t)).toBeLessThan(1e-6);

      // Free at 1.60 s (S1, S12).
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }

  it('does not touch freed Rapier bodies if Gore.sweep freezes/sinks the held arm before THROW', () => {
    const m = fakeApi([]);
    arm.hooks!.begin!(m.api);
    let frozen = false;
    const assertNotFrozen = () => {
      if (frozen) throw new Error('wrote to freed Rapier body');
    };
    const dt = 1 / 60;
    for (let t = 0; t <= LENGTH + 1e-4; t += dt) {
      m.setKeys(t);
      if (t >= RIP && t - dt < RIP) {
        arm.hooks!.cue!(m.api, 'rip');
        const loose = m.getLoose()!;
        for (const p of loose.rag.parts) {
          const origT = p.body.setTranslation;
          const origR = p.body.setRotation;
          const origL = p.body.setLinvel;
          const origA = p.body.setAngvel;
          p.body.setTranslation = v => { assertNotFrozen(); return origT(v); };
          p.body.setRotation = q => { assertNotFrozen(); return origR(q); };
          p.body.setLinvel = v => { assertNotFrozen(); return origL(v); };
          p.body.setAngvel = v => { assertNotFrozen(); return origA(v); };
        }
        const origDrive = loose.rag.drive;
        loose.rag.drive = () => { assertNotFrozen(); origDrive(); };
      }
      if (t >= KILL && t - dt < KILL) {
        // Simulate wave:clear -> Gore.sweep -> sinkLimb -> Rag.freeze() while the arm is still held.
        const loose = m.getLoose() as unknown as { sinking?: number; rag: { active?: boolean } };
        frozen = true;
        loose.rag.active = false;
        loose.sinking = t;
      }
      if (t >= THROW && t - dt < THROW) arm.hooks!.cue!(m.api, 'throw');
      arm.hooks!.frame!(m.api, t, dt);
    }
    arm.hooks!.end!(m.api, false);
    expect(frozen).toBe(true);
    expect(armMetrics.released).toBe(true);
  });

  it('R1 mirrored on Outpost: when armL is already gone, rips armR and kills with mirrored throw', () => {
    const g = game();
    const s = g.man(false);
    (s.e.char.severed as Set<GoreRegion>).add('armL');
    g.run(0.3);
    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', k => kills.push(k));
    expect(g.start(s)).toBe(true);
    g.run(1.8);
    expect(g.severedRegions.length).toBe(1);
    expect(g.severedRegions[0]!.region).toBe('armR');
    expect(kills.length).toBe(1);
    expect(kills[0]!.damage.source).toBe('execute_arm');
    expect(kills[0]!.damage.dir.x).toBeGreaterThan(0.5);
  });
});

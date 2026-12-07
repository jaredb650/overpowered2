/**
 * Execution `faceDent` ("face dent and knee"): contract, timing, sound cues, and the scene played frame by frame on the
 * real physics, gore, animator, first-person arms and leg, for a standing and a kneeling man and an abort: every machine
 * check of the punch, the jolt, the clinch, the haul, the knee, the pop-up, the handoff and the seizure.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildWalkMesh, BloodSurfacePool } from '../../../../characters/anatomy/bloodSurface';
import { buildInterior, measureBody } from '../../../../characters/anatomy/build';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { Character, type ArchetypeData } from '../../../../characters/Character';
import { parseModel } from '../../../../characters/model';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { createGoreSystem } from '../../../../gore/index';
import { GRAVITY, Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { Arm, UPPER_LEN } from '../../../../weapons/viewmodels/arms';
import { ExecHands, inView } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { Legs } from '../../../../weapons/viewmodels/legs';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, levelAt, maxLength, riseAt, type Cue, type PickFacts } from '../scene';
import boneSpear from './boneSpear';
import faceDent, {
  ARM_FROM, CATCH_L, CHAMBER, CLINCH, DRAW, FALL_G, GRAB, HOLD_WIND, JOLT_END, JOLT_MIN_DEG, JOLT_SEC, KILL_SPEC, KNEE_GONE, KNEE_HIT, KNEE_PEAK,
  KNEE_PITCH_FLOOR, KNEE_START, LENGTH, LET_GO, PUNCH, PUNCH_STAY, RELEASE, REST, RETRACT, SEIZE, SETTLED, THROWN, WIND, faceDentMetrics,
} from './faceDent';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const baseFacts: PickFacts = {
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: false, weapon: 'smg', type: 'trooper',
};

const REQUIRED_SOUNDS: readonly (readonly [string, number])[] = [
  ['hit_punch', GRAB],
  ['corpse_punch', PUNCH],
  ['bone_crack', PUNCH],
  ['skull_fragments', PUNCH],
  ['wet_squelch', PUNCH],
  ['hit_punch', CATCH_L],
  ['hit_punch', CLINCH],
  ['kick_swing', KNEE_START + 0.04],
  ['skull_fragments', KNEE_HIT],
  ['exec_chop_break', KNEE_HIT],
  ['gib_squelch', KNEE_HIT],
  ['blood_splatter', KNEE_HIT],
  ['stomp_crunch', KNEE_HIT],
];

/** Every bone of his that is drawn moving: none may be still for more than 0.15 s while he lives. His feet are left out:
 *  a foot planted on the floor is meant to be still. */
const LIVE_BONES = [
  HB.hips, HB.spine, HB.chest, HB.neck, HB.head, HB.upperArmL, HB.foreArmL, HB.handL, HB.upperArmR, HB.foreArmR, HB.handR,
  HB.thighL, HB.shinL, HB.thighR, HB.shinR,
] as const;
const STILL_SPEED = 0.12;
/** `FD_TRACE=<folder>`: a line a frame, the scene's numbers and the handoff's speeds are written there (for tuning). */
const TRACE = process.env.FD_TRACE ? resolve(process.cwd(), process.env.FD_TRACE) : null;
if (TRACE) mkdirSync(TRACE, { recursive: true });
/** rig.ts's elbow poles (not exported there). */
const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);

describe('faceDent scene: contract, registry, timing, and audio cues', () => {
  it('is registered as faceDent, real, smooth, long (2.4 s), for standing and kneeling victims', () => {
    expect(SCENES.find(s => s.id === 'faceDent')).toBe(faceDent);
    expect(faceDent.placeholder).toBeFalsy();
    expect(faceDent.smooth).toBe(true);
    expect(faceDent.long).toBe(true);
    expect(faceDent.bodies).toEqual(['stand', 'kneel']);
    expect(faceDent.length).toBe(LENGTH);
    expect(LENGTH).toBe(2.4);
    expect(maxLength(faceDent)).toBe(MAX_LENGTH_LONG);
    expect(faceDent.killAt).toBe(KNEE_HIT);
    // He is the scene's through the pop-up: his ragdoll takes him past the top of it, with his root still for the core's
    // ROOT_STILL before.
    expect(faceDent.ragdollAt).toBe(THROWN);
    expect(THROWN - KNEE_HIT).toBeGreaterThanOrEqual(ROOT_STILL);
    expect(faceDent.drawAt).toBe(DRAW);
    expect(faceDent.tail ?? 0).toBe(0);
    expect(checkScene(faceDent, sounds)).toEqual([]);
    // The pop-up falls as a ragdoll will, and the clinch's hands are laid along arms that come from the rig's own shoulders.
    expect(FALL_G).toBe(-GRAVITY);
    expect(ARM_FROM.L).toEqual(SHOULDER_L.toArray());
    expect(ARM_FROM.R).toEqual(SHOULDER_R.toArray());
  });

  it('has the moment-by-moment order: the collar let go before the punch lands, the jolt, the catch, the clinch, the haul, the knee, the pop-up', () => {
    const beats = [REST, GRAB, WIND, HOLD_WIND, LET_GO, PUNCH, PUNCH_STAY, JOLT_END, RETRACT, CATCH_L, CLINCH, CHAMBER, KNEE_START, KNEE_HIT, KNEE_PEAK, THROWN, KNEE_GONE, RELEASE, SETTLED, DRAW, LENGTH];
    expect(beats).toEqual([0, 0.15, 0.32, 0.36, 0.41, 0.44, 0.50, 0.56, 0.62, 0.72, 0.86, 1.04, 1.16, 1.34, 1.40, 1.52, 1.62, 1.74, 2.0, 2.06, 2.40]);
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    // The collar is let go as the punch is driven in: before it lands.
    expect(LET_GO).toBeLessThan(PUNCH);
    expect(LET_GO).toBeGreaterThan(HOLD_WIND);
    // The jolt is over in JOLT_SEC; the left palm lands first and the right is laid over it.
    expect(JOLT_END - PUNCH).toBeCloseTo(JOLT_SEC, 9);
    expect(CATCH_L).toBeLessThan(CLINCH);
    // The clinch is held for a beat before the knee leaves, and the knee is a strike, not a push (under 0.2 s).
    expect(KNEE_START - CLINCH).toBeGreaterThanOrEqual(0.25);
    expect(KNEE_HIT - KNEE_START).toBeLessThanOrEqual(0.2);

    const vKeys = faceDent.victim;
    // His root does not move after the knee: the pop-up is the hook's, off a root that is still for the handoff.
    expect(vKeys[vKeys.length - 1]!.t).toBeLessThanOrEqual(THROWN - ROOT_STILL);
    expect(vKeys[vKeys.length - 1]!.pull).toBeCloseTo(vKeys[vKeys.length - 2]!.pull! - 0.02, 9);
    // The first key leaves a kneeling man on his knees for the hand to take his collar; every key from the grab on stands
    // him up (and changes nothing for a man on his feet): he is never folded onto his knees again.
    expect('kneel' in vKeys[0]!.shape).toBe(false);
    for (const k of vKeys.slice(1)) {
      expect(k.shape.kneel, `kneel at ${k.t}`).toBe(0);
      expect(k.shape.drop ?? 0, `drop at ${k.t}`).toBeLessThan(0.05);
    }
  });

  it('shares boneSpear base weight, requires headWhole, covers stand/kneel/cower/panic, excludes katana', () => {
    expect(faceDent.weight).toBe(boneSpear.weight);
    expect(faceDent.weapons).toBeUndefined();
    expect(faceDent.allowed!(baseFacts)).toBe(true);
    expect(faceDent.allowed!({ ...baseFacts, headWhole: false })).toBe(false);
    expect(allowedScenes(SCENES, baseFacts).includes(faceDent)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'kneel', state: 'surrendered' }).includes(faceDent)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'kneel', state: 'cower' }).includes(faceDent)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'stand', state: 'panic' }).includes(faceDent)).toBe(true);
    expect(allowedScenes(SCENES, { ...baseFacts, body: 'floor', state: 'floor' }).includes(faceDent)).toBe(false);
    // Katana ('sword') in hand draws only from katana scenes (never picks faceDent).
    const katanaFacts: PickFacts = { ...baseFacts, weapon: 'sword' };
    const katanaAllowed = allowedScenes(SCENES, katanaFacts);
    for (const roll of [0, 0.25, 0.5, 0.75, 0.99]) {
      expect(pickScene(katanaAllowed, katanaFacts, [], null, roll)?.id).not.toBe('faceDent');
    }
  });

  it('keys every required catalog sound, no shake and one kick at each of the two blows, a blunt head kill that bursts the head, and no slow motion', () => {
    const at = (t: number): Cue[] => faceDent.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    for (const [soundId, cueT] of REQUIRED_SOUNDS) {
      expect(isSound(soundId), `catalog has ${soundId}`).toBe(true);
      expect(at(cueT).some(c => 'sound' in c && c.sound === soundId), `${soundId} at ${cueT}`).toBe(true);
    }
    // Every sound the scene plays is the catalog's.
    for (const c of faceDent.cues) if ('sound' in c) expect(isSound(c.sound), `catalog has ${c.sound}`).toBe(true);
    // The camera: no trauma shake at all (owner, 2026-12-06), and exactly one kick at each blow.
    expect(faceDent.cues.filter(c => 'shake' in c)).toEqual([]);
    const kicks = faceDent.cues.filter(c => 'kick' in c);
    expect(kicks.map(c => c.t)).toEqual([PUNCH, KNEE_HIT]);
    // It looks at the middle of his head for both bodies, trailing it (so his shaking does not shake the picture).
    expect(faceDent.framing.stand!.aim).toBe('head');
    expect(faceDent.framing.kneel!.aim).toBe('head');
    expect(faceDent.follow).toBeGreaterThan(0);
    // No key of the camera snaps.
    for (const k of faceDent.camera) expect(k.ease).not.toBe('snap');
    expect(faceDent.kill).toBeNull();
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(KILL_SPEC.slice).toBeUndefined();
    // No seizure is rolled at the kill (it bursts his head); the scene starts its own once he is down.
    expect(KILL_SPEC.headBurst).toBe(true);
    expect(KILL_SPEC.seize).toBeUndefined();
    expect(SEIZE.skipTonic).toBeFalsy();
  });
});

describe('the camera options the face dent added to the core (opt-in)', () => {
  it('no other scene uses them: every other scene keeps the eye and the look it always had', () => {
    for (const s of SCENES) {
      if (s === faceDent) continue;
      expect(s.follow, `${s.id} follow`).toBeUndefined();
      expect(s.kill?.headBurst, `${s.id} headBurst`).toBeUndefined();
      for (const k of s.camera) {
        expect(k.level, `${s.id} camera key at ${k.t}`).toBeUndefined();
        expect(k.rise, `${s.id} camera key at ${k.t}`).toBeUndefined();
      }
      for (let t = 0; t <= s.length; t += 0.05) {
        expect(levelAt(s, t), `${s.id} level at ${t.toFixed(2)}`).toBe(0);
        expect(riseAt(s, t), `${s.id} rise at ${t.toFixed(2)}`).toBe(0);
      }
    }
  });

  it('`level` and `rise` are 0 before they are keyed, 1 where they are keyed 1, between in between, in both track modes', () => {
    for (const [name, at] of [['level', levelAt], ['rise', riseAt]] as const) {
      const keys = [{ t: 0, [name]: 0 }, { t: 1, [name]: 1 }, { t: 2, [name]: 1 }, { t: 3 }];
      for (const smooth of [false, true]) {
        const sc = { camera: keys, smooth };
        expect(at(sc, -1)).toBe(0);
        expect(at(sc, 0)).toBe(0);
        expect(at(sc, 0.5)).toBeGreaterThan(0.2);
        expect(at(sc, 0.5)).toBeLessThan(0.8);
        expect(at(sc, 1.5)).toBeCloseTo(1, 6);
        expect(at(sc, 2.5)).toBeGreaterThan(0.2);
        expect(at(sc, 2.5)).toBeLessThan(0.8);
        expect(at(sc, 3)).toBe(0);
      }
    }
  });

  it('the face dent: the lean down to a kneeling man is there as his collar is taken and given back by the wind-up, to the end; the eye is never tied to his head', () => {
    expect(riseAt(faceDent, 0)).toBe(0);
    expect(riseAt(faceDent, GRAB)).toBe(0);
    for (let t = WIND; t <= LENGTH - 0.04; t += 0.02) expect(riseAt(faceDent, t), `rise at ${t.toFixed(2)}`).toBeCloseTo(1, 6);
    for (let t = 0; t <= LENGTH; t += 0.02) expect(levelAt(faceDent, t), `level at ${t.toFixed(2)}`).toBe(0);
  });
});

describe('faceDent live simulation (real Rapier physics, Character, GoreSystem, first-person arms and leg)', () => {
  let saved: ActiveContract;
  let trooperData: ArchetypeData;
  let kit: Kit;
  const sharedTime = { elapsed: 0 };

  beforeAll(async () => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
      }),
    });
    const material = new THREE.MeshStandardMaterial();
    kit = new Kit({
      hard: material, soft: material, glass: material, decal: material,
      decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);

    const def = archetypeById('trooper');
    const rig = rigFor(def);
    const raw = readFileSync(resolve(process.cwd(), 'public/assets/characters/trooper.bin'));
    const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const skel = model.meta.skeleton;
    const bindPositions = skel.map(s => new THREE.Vector3(...s.pos));
    const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    const children: number[][] = skel.map(() => []);
    for (let i = 0; i < skel.length; i++) if (skel[i]!.parent >= 0) children[skel[i]!.parent]!.push(i);
    const measure = measureBody(model, rig, bindPositions);
    const mat = new THREE.MeshStandardMaterial({ color: 0xb0b8c0 });
    const bloodPool = new BloodSurfacePool();
    const walkMesh = buildWalkMesh(model);
    trooperData = {
      id: 'trooper', def, rig, model, material: mat, woundMaterial: mat, woundDiscardMaterial: mat, farMaterial: mat,
      interior: buildInterior(model, rig, bindPositions, 29, 1, measure),
      interiorFar: buildInterior(model, rig, bindPositions, 29, 0.5, measure),
      flesh: measure.flesh, interiorMaterial: null, backingMaterial: null, time: sharedTime, boneCount: skel.length,
      bindInverses, bindPositions, children, walkMesh, bloodPool,
      acquireLimb() { throw new Error('unused'); },
    };
  });

  afterAll(() => {
    Object.assign(ACTIVE, saved);
    vi.unstubAllGlobals();
  });

  function spawnTrooper(atPos: THREE.Vector3 | undefined, scene: THREE.Scene): CharacterInstance {
    const c = new Character(trooperData);
    c.reset();
    if (atPos) c.root.position.copy(atPos);
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    return c;
  }

  /** A floor of its own for one run: a world shared between runs keeps the last run's man standing in it as a collider. */
  async function freshWorld(): Promise<Physics> {
    const world = await Physics.create();
    world.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    world.flushQueries();
    return world;
  }

  function buildHarness(opts: { surrendered: boolean; enemyType?: EnemyId; world: Physics }) {
    const physics = opts.world;
    const scene = new THREE.Scene();
    const viewScene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(76, 1440 / 900, 0.05, 100);
    const viewCam = new THREE.PerspectiveCamera(76, 1440 / 900, 0.02, 20);
    const legs = new Legs(kit);
    viewScene.add(legs.root);
    // The real two-hand layer: the arms are solved, so an elbow and a sleeve's end are where the game draws them.
    const hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);

    const ctx = makeCtx({
      physics,
      render: {
        scene, camera: cam, viewCamera: viewCam,
        decals: { add() {}, splat() {}, clear() {} },
        beforeDraw: new Set(),
        materials: { patch: <T>(m: T) => m },
      } as unknown as Ctx['render'],
    });
    const gore = createGoreSystem(ctx);
    (ctx as unknown as { gore: unknown }).gore = gore;
    gore.init();

    const soundEvents: { id: string; t: number }[] = [];
    const shakes: number[] = [];
    const kicks: number[] = [];
    const holsteredCalls: boolean[] = [];
    const scales: number[] = [];
    const takeDamage = vi.fn();

    const player = {
      position: new THREE.Vector3(0, 0, 5.6),
      eye: new THREE.Vector3(0, 1.72, 5.6),
      forward: new THREE.Vector3(0, 0, -1),
      velocity: new THREE.Vector3(),
      yaw: 0, pitch: opts.surrendered ? -0.32 : -0.08, alive: true, state: 'ground', parked: false, grace: 0,
      health: 100, maxHealth: 100, armor: 10, maxArmor: 100,
      park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
      carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.72, p.z); },
      unpark(g = 0) { this.parked = false; this.grace = g; },
      heal() {}, addArmor() {}, takeDamage,
    };
    (ctx as unknown as { player: typeof player }).player = player;
    (ctx as unknown as { camera: unknown }).camera = {
      addTrauma(a: number) { shakes.push(a); },
      kick() { if (sceneStartElapsed >= 0) kicks.push(ctx.time.elapsed - sceneStartElapsed); },
      fovPunch() {},
    };
    let sceneStartElapsed = -1;
    (ctx as unknown as { audio: unknown }).audio = {
      play(id: string) {
        if (sceneStartElapsed >= 0) soundEvents.push({ id, t: ctx.time.elapsed - sceneStartElapsed });
      },
      duck() {},
    };
    (ctx as unknown as { weapons: unknown }).weapons = {
      current: 'smg',
      setHolstered(on: boolean) { holsteredCalls.push(on); },
    };
    (ctx as unknown as { viewmodel: unknown }).viewmodel = {
      execHands: hands,
      toView: (w: THREE.Vector3, out: THREE.Vector3) => {
        out.copy(w).applyMatrix4(cam.matrixWorldInverse);
        const k = Math.tan((viewCam.fov * Math.PI) / 360) / Math.tan((cam.fov * Math.PI) / 360);
        out.x *= k;
        out.y *= k;
        return out.applyMatrix4(viewCam.matrixWorld);
      },
      poseExecKnee: (kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive?: number, straight?: boolean) => legs.poseExecKnee(kneecapView, outKneecapView, drive, straight),
      clearExecLeg: () => legs.clearExecLeg(),
    };
    (ctx as unknown as { hud: unknown }).hud = { feed() {}, follow: () => () => {} };
    (ctx as unknown as { input: unknown }).input = { labelFor: () => 'F' };
    (ctx as unknown as { characters: unknown }).characters = {
      spawn: (_id: EnemyId, atPos: THREE.Vector3) => spawnTrooper(atPos, scene),
      despawn() {}, update() {},
    };
    (ctx as unknown as { progression: unknown }).progression = { isActive: () => false };

    const manager = new EnemyManager(ctx as unknown as Ctx);
    (ctx as unknown as { enemies: unknown }).enemies = manager;
    const o = manager.outpost as Outpost;
    o.init();
    const x = o.executions as Executions;
    const w = (manager as unknown as { w: { now: number } }).w;

    const pos = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, pos.clone());
    const s = o.soldierOf(o.enlistInto(squad, opts.enemyType ?? 'trooper', pos.clone())!)!;
    if (opts.surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }

    const step = (dt = 1 / 60) => {
      ctx.time.dt = ctx.time.playerDt = dt;
      ctx.time.elapsed += dt;
      ctx.time.playerElapsed += dt;
      ctx.time.frame++;
      w.now = ctx.time.elapsed;
      (manager as unknown as { sensePlayer(): void }).sensePlayer();
      x.update();
      if (s.e.alive) {
        s.e.char.root.position.copy(s.e.position);
        s.e.char.root.rotation.y = s.e.yaw;
        s.e.char.anim.update(dt, 0);
        s.e.char.root.updateMatrixWorld(true);
      }
      physics.step(dt);
      gore.update();
      cam.position.copy(player.eye);
      cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
      cam.updateMatrixWorld(true);
      viewCam.updateMatrixWorld(true);
      (x as unknown as { late(): void }).late();
      // No slow motion, ever: the clock's scale is never touched.
      scales.push((ctx.time as unknown as { scale?: number }).scale ?? 1);
    };

    const start = (): boolean => {
      if (opts.surrendered) {
        (s.e.char.anim as { setPosture?: (p: string) => void }).setPosture?.('kneel');
      }
      for (let i = 0; i < 60; i++) step();
      sceneStartElapsed = ctx.time.elapsed;
      return x.startOn(s, 'faceDent');
    };

    /** His ragdoll's seizure, if it has one running (gore's own state). */
    const seizure = (): { phase: string; active: boolean } | null => {
      const owned = (gore as unknown as { owned: Map<CharacterInstance, { rag: { muscle?: { seize: { phase: string; active: boolean } | null } } | null }> }).owned;
      return owned.get(s.e.char)?.rag?.muscle?.seize ?? null;
    };

    return { ctx, gore, player, x, s, legs, hands, cam, viewCam, soundEvents, shakes, kicks, holsteredCalls, scales, takeDamage, step, start, seizure };
  }

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: every machine check (the punch, the collar let go, the jolt, the clinch, his head down the picture into the knee, the pop-up, a handoff with no jump in speed, on his back and seizing there)`, async () => {
      const h = buildHarness({ surrendered, world: await freshWorld() });
      const kills: { k: KillEvent; t: number }[] = [];
      const ends: number[] = [];
      let startElapsed = 0;
      h.ctx.events.on('enemy:killed', k => kills.push({ k, t: h.ctx.time.elapsed - startElapsed }));
      h.ctx.events.on('execution:end', () => ends.push(h.ctx.time.elapsed - startElapsed));

      expect(h.start()).toBe(true);
      startElapsed = h.ctx.time.elapsed;

      const dt = 1 / 60;
      const bones = h.s.e.char.bones;
      const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(bones[b]!.matrixWorld);
      const prevBonePos = LIVE_BONES.map(() => new THREE.Vector3());
      const curBonePos = new THREE.Vector3();
      const stillStreak = LIVE_BONES.map(() => 0);
      const maxStill = LIVE_BONES.map(() => 0);
      let hasPrev = false;

      // The leg in the picture: the hip end of the thigh must stay under the bottom of the screen whenever any of the leg
      // is drawn (it was a black shape across the lens when the hip sat beside the camera).
      const thigh = h.legs.root.children.filter(c => c.name === 'thigh')[1]!;
      const shin = h.legs.root.children.filter(c => c.name === 'shin')[1]!;
      const hipView = new THREE.Vector3();
      const seg = new THREE.Line3();
      const near = new THREE.Vector3();
      const eyeView = new THREE.Vector3();
      let hipHighest = -Infinity;
      let thighNearest = Infinity;
      let legFrames = 0;
      // A sleeve's cut end must never be in the picture while its arm is drawn.
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(h.viewCam.fov / 2));
      let sleeveSeen = 0;
      let sleeveSeenAt = NaN;
      let sleeveLastAt = NaN;
      const sleeveEnd = new THREE.Vector3();
      // Where the player stood and looked as he died, for the throw's measure.
      const eyeAtKnee = new THREE.Vector3();
      const awayAtKnee = new THREE.Vector3();
      let deadSeen = false;
      // The handoff: how fast his trunk, his stump and his shins were going on each frame round it (m/s, the world).
      const HAND = [HB.hips, HB.chest, HB.head, HB.shinL, HB.shinR] as const;
      const track: { t: number; alive: boolean; p: THREE.Vector3[] }[] = [];
      // His head down the picture: its height on the screen (% down) each frame from the clinch to the knee.
      const headDown: number[] = [];
      const scr = new THREE.Vector3();
      // On the floor: how far up his chest faces every frame from the seizure's start, and the seizure's phases as they come.
      let chestUpMin = Infinity;
      const phases: string[] = [];
      let handMoved = 0;
      const handPrev = new THREE.Vector3();
      const trace: string[] = [];

      // The whole scene, and on until the seizure is over (the player is free at LENGTH; he is still convulsing).
      const seizeSeconds = (SEIZE.tonic ?? 0) + (SEIZE.clonic ?? 0) + (SEIZE.fade ?? 0);
      const totalFrames = Math.ceil((LENGTH + 0.2 + seizeSeconds) * 60);
      for (let f = 0; f < totalFrames; f++) {
        h.step(dt);
        const t = h.ctx.time.elapsed - startElapsed;
        if (h.legs.root.visible && thigh.visible) {
          legFrames++;
          // The thigh's own origin is the hip (view space). Ahead of the eye, its height against the screen's bottom edge
          // at its depth (-1: on the edge, lower is further under it); beside or behind the eye it is not in the picture.
          hipView.copy(thigh.position);
          const edge = Math.abs(hipView.z) * Math.tan(THREE.MathUtils.degToRad(h.viewCam.fov / 2));
          if (hipView.z < -0.02) hipHighest = Math.max(hipHighest, hipView.y / edge);
          // And the nearest the thigh's own line (hip to knee) comes to the eye.
          seg.set(thigh.position, shin.position).closestPointToPoint(eyeView, true, near);
          thighNearest = Math.min(thighNearest, near.length());
        }
        if (h.hands.owns && t >= GRAB && t < DRAW) {
          for (const side of ['L', 'R'] as const) {
            const hand = side === 'L' ? h.hands.L : h.hands.R;
            if (!hand.shown) continue;
            // Where the sleeve's cut end really is: an upper arm's length back from the elbow, toward the shoulder the
            // solve used (with the forearm turned onto the hand's line the elbow is not on the shoulder's own line).
            const shoulder = side === 'L' ? h.hands.endL : h.hands.endR;
            const elbow = h.hands.arm(side).bones[1]!.position;
            sleeveEnd.copy(elbow).sub(shoulder);
            if (sleeveEnd.lengthSq() > 1e-8) sleeveEnd.normalize().multiplyScalar(-UPPER_LEN).add(elbow);
            else sleeveEnd.copy(shoulder);
            if (inView(shoulder, tanHalf, h.viewCam.aspect) || inView(sleeveEnd, tanHalf, h.viewCam.aspect)) {
              sleeveSeen++;
              if (Number.isNaN(sleeveSeenAt)) sleeveSeenAt = t;
              sleeveLastAt = t;
            }
          }
        }
        if (!deadSeen && !h.s.e.alive) {
          deadSeen = true;
          eyeAtKnee.copy(h.player.eye);
          awayAtKnee.set(-Math.sin(h.player.yaw), 0, -Math.cos(h.player.yaw));
        }
        h.s.e.char.root.updateMatrixWorld(true);
        if (t > KNEE_HIT - 0.1 && t < THROWN + 0.2) track.push({ t, alive: h.s.e.alive, p: HAND.map(b => at(b)) });
        if (t >= CLINCH && t < KNEE_HIT - dt / 2 && h.s.e.alive) {
          scr.copy(at(HB.head)).add(new THREE.Vector3(0, 0.09, 0.015).applyQuaternion(bones[HB.head]!.getWorldQuaternion(new THREE.Quaternion()))).project(h.cam);
          headDown.push((1 - scr.y) * 50);
        }
        // No bone still while he lives (to the knee: after it he is thrown, not still).
        if (h.s.e.alive && t > 0.02 && t < KNEE_HIT - 0.01) {
          for (let bi = 0; bi < LIVE_BONES.length; bi++) {
            const b = bones[LIVE_BONES[bi]!]!;
            curBonePos.setFromMatrixPosition(b.matrixWorld);
            if (hasPrev) {
              const spd = curBonePos.distanceTo(prevBonePos[bi]!) / dt;
              if (spd < STILL_SPEED) {
                stillStreak[bi]! += dt;
                if (stillStreak[bi]! > maxStill[bi]!) maxStill[bi] = stillStreak[bi]!;
              } else {
                stillStreak[bi] = 0;
              }
            }
            prevBonePos[bi]!.copy(curBonePos);
          }
          hasPrev = true;
        }
        if (faceDentMetrics.seizeAt >= 0 && t > faceDentMetrics.seizeAt) {
          const up = new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y;
          chestUpMin = Math.min(chestUpMin, up);
          const sz = h.seizure();
          if (sz?.active && phases[phases.length - 1] !== sz.phase) phases.push(sz.phase);
          const hand = at(HB.handL);
          if (sz?.active && sz.phase === 'clonic') handMoved += hand.distanceTo(handPrev);
          handPrev.copy(hand);
        }
        if (TRACE) {
          const head = at(HB.head).add(new THREE.Vector3(0, 0.09, 0.015).applyQuaternion(bones[HB.head]!.getWorldQuaternion(new THREE.Quaternion())));
          const hs = head.clone().project(h.cam);
          const hips = at(HB.hips);
          const chestQ = bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion());
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(chestQ);
          const pl = h.hands.L.shown ? Math.hypot(h.hands.L.position.x, h.hands.L.position.y, h.hands.L.position.z) : NaN;
          const pr = h.hands.R.shown ? Math.hypot(h.hands.R.position.x, h.hands.R.position.y, h.hands.R.position.z) : NaN;
          trace.push([
            t.toFixed(3), h.s.e.alive ? 'A' : 'D',
            `eye z${(h.player.eye.z - 4).toFixed(2)} y${h.player.eye.y.toFixed(2)} p${THREE.MathUtils.radToDeg(h.player.pitch).toFixed(1)}`,
            `head z${(head.z - 4).toFixed(2)} y${head.y.toFixed(2)} scr ${((hs.x + 1) * 50).toFixed(0)},${((1 - hs.y) * 50).toFixed(0)}`,
            `hips z${(hips.z - 4).toFixed(2)} y${hips.y.toFixed(2)}`,
            `feet z${(at(HB.footL).z - 4).toFixed(2)},${(at(HB.footR).z - 4).toFixed(2)} y${at(HB.footL).y.toFixed(2)}`,
            `chestBack ${THREE.MathUtils.radToDeg(Math.atan2(-up.z, up.y)).toFixed(0)}`,
            `wrist ${pl.toFixed(2)},${pr.toFixed(2)}`,
            `sleeve ${sleeveSeen}`,
            h.legs.root.visible && thigh.visible ? `knee view ${shin.position.toArray().map(v => v.toFixed(2)).join(',')} scr ${(50 - 50 * (shin.position.y / -shin.position.z) / tanHalf).toFixed(0)}% hip ${thigh.position.toArray().map(v => v.toFixed(2)).join(',')}` : '',
          ].join('  '));
        }
      }

      const m = faceDentMetrics;
      const mode = surrendered ? 'kneel' : 'stand';
      if (TRACE) {
        writeFileSync(resolve(TRACE, `trace-${mode}.txt`), `${trace.join('\n')}\n${JSON.stringify(m, null, 1)}\n`);
      }

      // 1. Neither he nor any bone of him still for more than 0.15 s while he lives.
      const worstStill = Math.max(...maxStill);
      expect(worstStill, `${mode} still (${maxStill.map(v => v.toFixed(3)).join(', ')})`).toBeLessThanOrEqual(0.15);

      // 2. Strike travel, straight line, acceleration, and zero wrist roll. Each blow travels at least 0.4 m and the arm
      //    or the leg does the work: most of that travel is the limb's own (measured on the screen, the body's drive left out).
      expect(m.punchTravelM, `${mode} punchTravelM`).toBeGreaterThanOrEqual(0.50);
      expect(m.punchArmTravelM, `${mode} punchArmTravelM (the arm's own)`).toBeGreaterThanOrEqual(0.4);
      expect(m.punchLineDevDeg, `${mode} punchLineDevDeg`).toBeLessThanOrEqual(8);
      expect(m.punchEndSpeed, `${mode} punch accelerates`).toBeGreaterThan(m.punchStartSpeed);
      expect(m.punchWristRollRatio, `${mode} punchWristRollRatio`).toBeLessThanOrEqual(0.30);
      expect(m.kneeTravelM, `${mode} kneeTravelM`).toBeGreaterThanOrEqual(0.40);
      expect(m.kneeLegTravelM, `${mode} kneeLegTravelM (the leg's own)`).toBeGreaterThanOrEqual(0.36);
      expect(m.kneeEndSpeed, `${mode} knee accelerates (${JSON.stringify(m)})`).toBeGreaterThan(m.kneeStartSpeed);

      // 3. Contact errors: punch knuckles <= 3 cm of nose at the punch; kneecap <= 4 cm of his face at the knee.
      expect(m.punchContactErrCm, `${mode} punchContactErrCm`).toBeLessThanOrEqual(3.0);
      expect(m.kneeContactErrCm, `${mode} kneeContactErrCm`).toBeLessThanOrEqual(4.0);

      // 4. Every required sound within 1 frame of its cue.
      const frameTol = dt + 0.004;
      for (const [soundId, cueT] of REQUIRED_SOUNDS) {
        const match = h.soundEvents.find(e => e.id === soundId && Math.abs(e.t - cueT) <= frameTol);
        expect(match, `${mode} sound ${soundId} within 1 frame of ${cueT}s (heard: ${JSON.stringify(h.soundEvents.filter(e => e.id === soundId))})`).toBeTruthy();
      }

      // 5. Blood pouring from the punch to the end of the scene.
      expect(m.surfaceBloodTotalFrames, `${mode} surfaceBloodTotalFrames`).toBeGreaterThan(60);
      expect(m.surfaceBloodActiveFrames, `${mode} surfaceBloodActiveFrames`).toBe(m.surfaceBloodTotalFrames);

      // 6. The punch's gore, and the collar: let go as the punch is driven in (the hand is off it, at least 4 cm from where
      //    it held, by the frame the punch lands).
      expect(m.dentSwapped).toBe(true);
      expect(m.eyeGibsAfterPunch).toBeGreaterThanOrEqual(1);
      expect(m.danglingEyeAttachedAfterPunch).toBe(true);
      expect(m.eyeSwingDeg, `${mode} eyeSwingDeg`).toBeGreaterThanOrEqual(20);
      expect(m.collarHeldUntil, `${mode} collar held until`).toBeGreaterThan(HOLD_WIND);
      expect(m.collarHeldUntil, `${mode} collar let go at or before the punch`).toBeLessThanOrEqual(PUNCH);
      expect(m.collarGapAtPunchCm, `${mode} hand off the collar as the punch lands`).toBeGreaterThanOrEqual(4);

      // 7. He is on his feet from the wind-up to the knee (a kneeling man has been hauled up; nobody is folded down): his
      //    hips never under 85% of a standing man's.
      expect(m.hipLowestM, `${mode} lowest his hips went, wind-up to knee`).toBeGreaterThanOrEqual(0.97 * 0.85);

      // 8. The jolt: his back pitched back at least JOLT_MIN_DEG degrees within JOLT_SEC of the punch (a snap, not a
      //    stagger), further by the catch (he is going over), and both arms locked out straight.
      expect(m.joltBackDeg, `${mode} back snapped back within ${JOLT_SEC}s`).toBeGreaterThanOrEqual(JOLT_MIN_DEG);
      expect(m.tipBackDeg, `${mode} back by the catch`).toBeGreaterThan(m.joltBackDeg);
      expect(m.joltArmStraight, `${mode} arms locked straight`).toBeGreaterThanOrEqual(0.93);

      // 9. The clinch, every frame from the right palm landing to the knee: both palms within 3 cm of the back of his
      //    skull; stacked (the right at least 1 cm further out than the left, and within 4 cm of it across his skull);
      //    each forearm at least 3 cm to its own side of his neck; nothing past the arm's reach, no sleeve end in view.
      expect(m.clinchFrames, `${mode} clinch frames`).toBeGreaterThanOrEqual(25);
      expect(m.palmOffSkullMaxCm, `${mode} palms off the back of his skull`).toBeLessThanOrEqual(3.0);
      expect(m.palmStackMinCm, `${mode} right palm over the left`).toBeGreaterThanOrEqual(1.0);
      expect(m.palmApartMaxCm, `${mode} palms apart across his skull`).toBeLessThanOrEqual(4.0);
      expect(m.forearmFrames, `${mode} forearm frames`).toBeGreaterThanOrEqual(25);
      expect(m.forearmSideMinCm, `${mode} each forearm to its own side of his neck`).toBeGreaterThanOrEqual(3.0);
      expect(m.palmReachMaxM, `${mode} furthest palm from the eye`).toBeLessThanOrEqual(REACH);
      expect(sleeveSeen, `${mode} frames a sleeve's cut end was in the picture (${sleeveSeenAt.toFixed(3)} to ${sleeveLastAt.toFixed(3)} s)`).toBe(0);

      // 10. His head down the picture: about the middle as the clinch goes on (42% to 58% down), lower every frame of the
      //     haul (never back up by more than 2%: it shakes in the hands), and in the lower part as the knee lands (62% to 76%).
      expect(m.headAtClinch[1], `${mode} head as the clinch goes on (${m.headAtClinch.map(v => v.toFixed(1)).join(', ')})`).toBeGreaterThanOrEqual(42);
      expect(m.headAtClinch[1], `${mode} head as the clinch goes on`).toBeLessThanOrEqual(58);
      expect(m.headAtKnee[1], `${mode} head as the knee lands (${m.headAtKnee.map(v => v.toFixed(1)).join(', ')})`).toBeGreaterThanOrEqual(62);
      expect(m.headAtKnee[1], `${mode} head as the knee lands`).toBeLessThanOrEqual(76);
      expect(Math.abs(m.headAtKnee[0] - 50), `${mode} head across the picture as the knee lands`).toBeLessThanOrEqual(6);
      let backUp = 0;
      for (let i = 1; i < headDown.length; i++) backUp = Math.max(backUp, headDown[i - 1]! - headDown[i]!);
      expect(backUp, `${mode} most his head went back up the picture in a frame of the haul`).toBeLessThanOrEqual(2);

      // 11. The collision. Contact in the lower quarter of the picture (75% down, give or take 9). His head going down or
      //     toward the player, the knee up and forward, and the two closing at 5 m/s or more: it is not a tap.
      expect(m.contactAt[1], `${mode} contact down the picture (${m.contactAt.map(v => v.toFixed(1)).join(', ')})`).toBeGreaterThanOrEqual(66);
      expect(m.contactAt[1], `${mode} contact down the picture`).toBeLessThanOrEqual(84);
      expect(Math.max(m.headDownMps, m.headTowardMps), `${mode} head down ${m.headDownMps.toFixed(2)} / toward ${m.headTowardMps.toFixed(2)} m/s`).toBeGreaterThanOrEqual(1.0);
      expect(m.headDownMps, `${mode} head going down`).toBeGreaterThan(0);
      expect(m.kneeUpMps, `${mode} knee going up`).toBeGreaterThanOrEqual(1.5);
      expect(m.kneeForwardMps, `${mode} knee going forward`).toBeGreaterThanOrEqual(1.0);
      expect(m.closingMps, `${mode} closing speed`).toBeGreaterThanOrEqual(5);
      expect(m.headDistM, `${mode} eye to his head at the knee`).toBeGreaterThanOrEqual(0.45);
      expect(m.headDistM, `${mode} eye to his head at the knee`).toBeLessThanOrEqual(0.75);
      expect(m.kneeStumpMounted).toBe(true);

      // 12. The pop-up: his hips rise after the knee (at least 8 cm), and at the top of it the stump is within 8% of the
      //     middle of the picture, before the handoff.
      expect(m.popRiseM, `${mode} hips risen after the knee`).toBeGreaterThanOrEqual(0.08);
      expect(m.popPeakAt, `${mode} top of the pop-up`).toBeGreaterThan(KNEE_HIT + 0.04);
      expect(m.popPeakAt, `${mode} top of the pop-up`).toBeLessThanOrEqual(THROWN + dt);
      expect(m.stumpOffCentrePct, `${mode} stump from the crosshair at the top (${m.stumpAtPeak.map(v => v.toFixed(1)).join(', ')})`).toBeLessThanOrEqual(8);

      // 13. The camera: never down at the floor from the catch to the handoff, and no snap anywhere (the most the look
      //     turns in one 1/60 s outside the two blows' own frames).
      expect(m.kneeBeatLowestPitchDeg, `${mode} lowest look, catch to handoff`).toBeGreaterThanOrEqual(KNEE_PITCH_FLOOR);
      expect(m.camWorstStepDeg, `${mode} biggest turn of the look in a frame (at ${m.camWorstStepAt.toFixed(3)} s)`).toBeLessThanOrEqual(2.6);
      // The leg comes up from under the picture: its hip end never above the bottom edge of the screen.
      expect(legFrames, `${mode} frames the leg is drawn`).toBeGreaterThanOrEqual(12);
      expect(hipHighest, `${mode} hip end of the thigh against the bottom edge (-1: on it)`).toBeLessThanOrEqual(-1.02);
      expect(thighNearest, `${mode} nearest the thigh comes to the eye`).toBeGreaterThanOrEqual(0.3);

      // 14. The handoff: no part of him changes speed by more than 1.5 m/s from the last frame he was the scene's to the
      //     first he was his ragdoll's (gravity alone is 0.3 of that; a throw of its own was 3 to 5).
      expect(m.handedOver, `${mode} handed over`).toBe(true);
      const dead = track.findIndex(r => !r.alive);
      expect(dead, `${mode} handoff frame in the track`).toBeGreaterThanOrEqual(3);
      const vel = (i: number, b: number) => track[i]!.p[b]!.clone().sub(track[i - 1]!.p[b]!).divideScalar(dt);
      let jump = 0;
      let jumpBone = -1;
      for (let b = 0; b < HAND.length; b++) {
        const d = vel(dead, b).distanceTo(vel(dead - 1, b));
        if (d > jump) {
          jump = d;
          jumpBone = HAND[b]!;
        }
      }
      expect(jump, `${mode} biggest change of speed at the handoff (bone ${jumpBone})`).toBeLessThanOrEqual(1.5);
      // And he is going back and over as he is handed on, his stump still above his hips.
      expect(vel(dead, 0).dot(awayAtKnee), `${mode} hips going away at the handoff`).toBeGreaterThanOrEqual(0.7);
      if (TRACE) {
        writeFileSync(resolve(TRACE, `trace-${mode}-handoff.txt`), [
          `biggest change of speed ${jump.toFixed(3)} m/s (bone ${jumpBone})`,
          ...HAND.map((bn, b) => `bone ${bn}: before ${vel(dead - 1, b).toArray().map(v => v.toFixed(2)).join(',')}  after ${vel(dead, b).toArray().map(v => v.toFixed(2)).join(',')}  next ${vel(dead + 1, b).toArray().map(v => v.toFixed(2)).join(',')}`),
          `still (s): ${maxStill.map(v => v.toFixed(3)).join(', ')}`,
          `sleeve frames ${sleeveSeen}; leg frames ${legFrames}; hipHighest ${hipHighest.toFixed(2)}; thighNearest ${thighNearest.toFixed(2)}`,
        ].join('\n'));
      }

      // 15. The fall (owner: "knock him all the way onto his back, so he falls away from you"). Settled, his chest faces
      //     up, his head is further from the player than his hips and his feet are nearer.
      h.s.e.char.root.updateMatrixWorld(true);
      const away = (p: THREE.Vector3) => p.clone().sub(eyeAtKnee).dot(awayAtKnee);
      const chestUp = new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y;
      const hipsAway = away(at(HB.hips)), headAway = away(at(HB.head));
      const feetAway = (away(at(HB.footL)) + away(at(HB.footR))) / 2;
      expect(deadSeen).toBe(true);
      expect(chestUp, `${mode} chest faces up when settled`).toBeGreaterThanOrEqual(0.7);
      expect(headAway - hipsAway, `${mode} head further from the player than his hips`).toBeGreaterThanOrEqual(0.35);
      expect(feetAway, `${mode} feet nearer the player than his head`).toBeLessThan(headAway - 0.5);
      expect(at(HB.hips).y, `${mode} hips on the floor`).toBeLessThan(0.35);
      expect(at(HB.head).y, `${mode} head end on the floor`).toBeLessThan(0.35);
      expect(m.settledChestUp, `${mode} settledChestUp`).toBeGreaterThanOrEqual(0.6);
      expect(m.settledHeadAwayM, `${mode} settledHeadAwayM`).toBeGreaterThanOrEqual(0.35);
      expect(m.thrownM, `${mode} thrownM`).toBeGreaterThanOrEqual(0.5);

      // 16. The seizure: started in the scene, once he was down on his back; it goes rigid, then convulses (his hand
      //     travels through the convulsions), and never turns him off his back (his chest never faces under 0.5 up,
      //     where 1 is flat on his back and below 0 is face down).
      expect(m.seizeAt, `${mode} seizure started`).toBeGreaterThan(THROWN);
      expect(m.seizeAt, `${mode} seizure started in the scene`).toBeLessThan(LENGTH - 0.1);
      expect(m.seizeChestUp, `${mode} on his back as it starts`).toBeGreaterThanOrEqual(0.6);
      expect(phases, `${mode} seizure phases`).toEqual(expect.arrayContaining(['tonic', 'clonic']));
      expect(handMoved, `${mode} hand travel through the convulsions`).toBeGreaterThanOrEqual(0.3);
      expect(chestUpMin, `${mode} least his chest faced up through the seizure`).toBeGreaterThanOrEqual(0.5);

      // One kill (the handoff at THROWN), no camera shake and one kick at each blow, no slow motion, the weapon drawn
      // back, the player free at the end and never hurt.
      expect(kills.length).toBe(1);
      expect(kills[0]!.k.damage.source).toBe('execute_faceDent');
      expect(Math.abs(kills[0]!.t - THROWN)).toBeLessThanOrEqual(frameTol);
      expect(h.shakes).toEqual([]);
      expect(h.kicks.length).toBe(2);
      expect(Math.abs(h.kicks[0]! - PUNCH)).toBeLessThanOrEqual(frameTol);
      expect(Math.abs(h.kicks[1]! - KNEE_HIT)).toBeLessThanOrEqual(frameTol);
      expect(Math.min(...h.scales), `${mode} slowest the clock ran`).toBe(1);
      expect(h.takeDamage).not.toHaveBeenCalled();
      expect(ends.length).toBe(1);
      expect(Math.abs(ends[0]! - LENGTH)).toBeLessThanOrEqual(frameTol);
      expect(h.player.parked).toBe(false);
      // Leg hidden cleanly after the knee.
      expect(h.legs.root.visible).toBe(false);

      h.gore.clear();
    });
  }

  it('four more of each, each with its own random draws: on his back every time, feet toward the player, seizing there and never turned off his back', async () => {
    const runs: { name: string; handed: boolean; seizeAt: number; chestUp: number; chestUpMin: number; headBeyond: number; feetNearer: number; stump: number }[] = [];
    for (const surrendered of [false, true]) {
      for (let run = 0; run < 4; run++) {
        const h = buildHarness({ surrendered, world: await freshWorld() });
        // Other draws for this run's blood, twitches and seizure.
        for (let i = 0; i < 7 + run * 13 + (surrendered ? 5 : 0); i++) Math.random();
        expect(h.start()).toBe(true);
        const startElapsed = h.ctx.time.elapsed;
        const bones = h.s.e.char.bones;
        const eye = new THREE.Vector3();
        const awayDir = new THREE.Vector3();
        let dead = false;
        let chestUpMin = Infinity;
        const frames = Math.ceil((LENGTH + 3.2) * 60);
        for (let f = 0; f < frames; f++) {
          h.step();
          if (!dead && !h.s.e.alive) {
            dead = true;
            eye.copy(h.player.eye);
            awayDir.set(-Math.sin(h.player.yaw), 0, -Math.cos(h.player.yaw));
          }
          const t = h.ctx.time.elapsed - startElapsed;
          if (faceDentMetrics.seizeAt >= 0 && t > faceDentMetrics.seizeAt) {
            chestUpMin = Math.min(chestUpMin, new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y);
          }
        }
        const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(bones[b]!.matrixWorld);
        const away = (p: THREE.Vector3) => p.clone().sub(eye).dot(awayDir);
        runs.push({
          name: `${surrendered ? 'kneel' : 'stand'} run ${run}`,
          handed: faceDentMetrics.handedOver,
          seizeAt: faceDentMetrics.seizeAt,
          chestUp: new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y,
          chestUpMin,
          headBeyond: away(at(HB.head)) - away(at(HB.hips)),
          feetNearer: away(at(HB.head)) - (away(at(HB.footL)) + away(at(HB.footR))) / 2,
          stump: faceDentMetrics.stumpOffCentrePct,
        });
        h.gore.clear();
      }
    }
    if (TRACE) {
      writeFileSync(resolve(TRACE, 'trace-runs.txt'), `${runs.map(r => `${r.name}: seizeAt ${r.seizeAt.toFixed(2)} chestUp ${r.chestUp.toFixed(2)} min ${r.chestUpMin.toFixed(2)} headBeyond ${r.headBeyond.toFixed(2)} feetNearer ${r.feetNearer.toFixed(2)} stump ${r.stump.toFixed(1)}`).join('\n')}\n`);
    }
    for (const r of runs) {
      expect(r.handed, `${r.name} handed over`).toBe(true);
      expect(r.seizeAt, `${r.name} seizure started in the scene`).toBeGreaterThan(THROWN);
      expect(r.chestUp, `${r.name} chest up at the end`).toBeGreaterThanOrEqual(0.7);
      expect(r.chestUpMin, `${r.name} least his chest faced up through the seizure`).toBeGreaterThanOrEqual(0.5);
      expect(r.headBeyond, `${r.name} head beyond his hips`).toBeGreaterThanOrEqual(0.35);
      expect(r.feetNearer, `${r.name} feet nearer the player than his head`).toBeGreaterThan(0.5);
      expect(r.stump, `${r.name} stump at the top of the pop-up`).toBeLessThanOrEqual(8);
    }
  });

  it('aborted after punch and before knee: cleans up exec leg and deals single fallback kill without mounting kneeStump', async () => {
    const h = buildHarness({ surrendered: false, world: await freshWorld() });
    const kills: KillEvent[] = [];
    h.ctx.events.on('enemy:killed', k => kills.push(k));

    expect(h.start()).toBe(true);
    for (let i = 0; i < Math.round(0.70 * 60); i++) h.step();
    expect(faceDentMetrics.dentSwapped).toBe(true);
    expect(kills.length).toBe(0);

    h.ctx.events.emit('execution:abort', { reason: 'test' } as never);
    for (let i = 0; i < 10; i++) h.step();
    expect(kills.length).toBe(1);
    expect(faceDentMetrics.kneeStumpMounted).toBe(false);
    expect(faceDentMetrics.handedOver).toBe(false);
    expect(h.legs.root.visible).toBe(false);

    h.gore.clear();
  });

  it('aborted in the knee itself (the leg up, his head in the hands): the leg is put away and he is killed once', async () => {
    const h = buildHarness({ surrendered: false, world: await freshWorld() });
    const kills: KillEvent[] = [];
    h.ctx.events.on('enemy:killed', k => kills.push(k));

    expect(h.start()).toBe(true);
    for (let i = 0; i < Math.round((KNEE_START + 0.1) * 60); i++) h.step();
    expect(h.legs.root.visible).toBe(true);
    expect(kills.length).toBe(0);

    h.ctx.events.emit('execution:abort', { reason: 'test' } as never);
    for (let i = 0; i < 10; i++) h.step();
    expect(kills.length).toBe(1);
    expect(h.legs.root.visible).toBe(false);
    expect(h.player.parked).toBe(false);

    h.gore.clear();
  });
});

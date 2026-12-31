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
import { ExecHands, inView, palmOf } from '../../../../weapons/viewmodels/execution';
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
import backhand from './backhand';
import { MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, levelAt, maxLength, riseAt, victimPoint, type Cue, type PickFacts } from '../scene';
import boneSpear from './boneSpear';
import faceDent, {
  ARM_FROM, BODY_LAND, CATCH_L, CLINCH, DRAG_GO, DRAW, FALL_G, GRAB, HOLD_WIND, JOLT_END, KILL_SPEC, KNEE_GONE, KNEE_HIT, KNEE_PEAK,
  KNEE_START, KNEE_STAY, LENGTH, LET_GO, LUNGE, OWN, OWN_LEAD, PUNCH, PUNCH_STAY, RELEASE, REST, RETRACT, SEIZE, SETTLED, STEP_GO, THROWN,
  WIND, faceDentMetrics, trunkPitch, victimFaceWorld,
} from './faceDent';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const baseFacts: PickFacts = {
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: false, weapon: 'smg', type: 'trooper',
};

const REQUIRED_SOUNDS: readonly (readonly [string, number])[] = [
  [OWN.grab, GRAB - OWN_LEAD.grab],
  ['ragdoll_gear_rattle', GRAB],
  ['gear_rustle', GRAB],
  ['hit_punch', GRAB],
  ['gear_rustle', 0.22],
  [OWN.punch_woosh, PUNCH - OWN_LEAD.punch_woosh],
  [OWN.punch_impact, PUNCH],
  [OWN.punch_break, PUNCH],
  ['kick_impact', PUNCH],
  ['exec_chop_break', PUNCH],
  ['bone_crack', PUNCH],
  ['wet_squelch', PUNCH],
  ['exec_head_pop', PUNCH + 0.02],
  ['exec_takedown_gasp', PUNCH + 0.03],
  ['exec_stab_grunt', PUNCH + 0.04],
  ['flesh_slosh', PUNCH + 0.05],
  ['gear_rustle', PUNCH + 0.05],
  ['exec_takedown_gurgle', 0.62],
  ['player_footstep', 0.66],
  [OWN.grab, CATCH_L - OWN_LEAD.clinch_grab],
  ['player_footstep', 0.80],
  ['wet_slap', CATCH_L],
  ['hit_punch', CATCH_L],
  ['wet_slap', CLINCH],
  ['hit_punch', CLINCH],
  ['gear_rustle', CLINCH],
  [OWN.pull, 1.14 - OWN_LEAD.pull],
  [OWN.drag_woosh, KNEE_HIT - OWN_LEAD.drag_woosh],
  ['ragdoll_rustle', DRAG_GO],
  ['ragdoll_gear_rattle', DRAG_GO],
  ['gear_rustle', DRAG_GO],
  ['player_footstep', 1.00],
  [OWN.knee_woosh, KNEE_HIT - OWN_LEAD.knee_woosh],
  ['player_footstep', 1.15],
  [OWN.ram_impact, KNEE_HIT],
  [OWN.face_burst, KNEE_HIT],
  ['stomp_sub', KNEE_HIT],
  ['stomp_crunch', KNEE_HIT],
  ['exec_skull_through', KNEE_HIT],
  ['head_burst', KNEE_HIT],
  ['skull_fragments', KNEE_HIT],
  ['blood_spray_short', KNEE_HIT + 0.02],
  ['blood_splatter', KNEE_HIT + 0.02],
  ['exec_bleed_gush', KNEE_HIT + 0.05],
  ['player_footstep', 1.44],
  ['ragdoll_slam_heavy', BODY_LAND],
  ['body_fall_concrete', BODY_LAND],
  ['ragdoll_gear_rattle', BODY_LAND],
  [OWN.gurgle, 1.84],
  ['ragdoll_rustle', 1.92],
  ['ragdoll_joint_crack', 1.92],
  ['ragdoll_bump', 2.08],
  ['blood_dribble', 2.08],
  ['ragdoll_rustle', 2.22],
  ['ragdoll_joint_crack', 2.22],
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
  it('is registered as faceDent, real, smooth, long (2.4 s), for standing and kneeling victims (T)', () => {
    expect(SCENES.find(s => s.id === 'faceDent')).toBe(faceDent);
    expect(faceDent.placeholder).toBeFalsy();
    expect(faceDent.smooth).toBe(true);
    expect(faceDent.long).toBe(true);
    expect(faceDent.bodies).toEqual(['stand', 'kneel']);
    expect(faceDent.length).toBe(2.4);
    expect(LENGTH).toBe(2.4);
    expect(maxLength(faceDent)).toBe(MAX_LENGTH_LONG);
    expect(faceDent.killAt).toBe(1.2);
    // He is the scene's through the pop-up: his ragdoll takes him past the top of it, with his root still for the core's
    // ROOT_STILL before.
    expect(faceDent.ragdollAt).toBe(1.3);
    expect(THROWN - KNEE_HIT).toBeGreaterThanOrEqual(ROOT_STILL);
    expect(faceDent.drawAt).toBe(2.12);
    expect(faceDent.tail ?? 0).toBe(0);
    expect(checkScene(faceDent, sounds)).toEqual([]);
    // The pop-up falls as a ragdoll will, and the clinch's hands are laid along arms that come from the rig's own shoulders.
    expect(FALL_G).toBe(-GRAVITY);
    expect(ARM_FROM.L).toEqual(SHOULDER_L.toArray());
    expect(ARM_FROM.R).toEqual(SHOULDER_R.toArray());
  });

  it('has the moment-by-moment order (D1, D6): grab, punch, jolt, reel, lunge, clinch, drag-down, overlapping knee, pop-up', () => {
    const beats = [
      REST, GRAB, WIND, HOLD_WIND, LET_GO, PUNCH, PUNCH_STAY, JOLT_END, STEP_GO, RETRACT, LUNGE,
      CATCH_L, CLINCH, DRAG_GO, KNEE_START, KNEE_HIT, KNEE_PEAK, THROWN, KNEE_STAY, RELEASE, KNEE_GONE, SETTLED, DRAW, LENGTH,
    ];
    expect(beats).toEqual([
      0, 0.15, 0.32, 0.36, 0.41, 0.44, 0.50, 0.54, 0.60, 0.62, 0.70,
      0.82, 0.88, 0.96, 1.07, 1.20, 1.26, 1.30, 1.32, 1.50, 1.54, 1.80, 2.12, 2.40,
    ]);
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    // The collar is let go as the punch is driven in: before it lands.
    expect(LET_GO).toBeLessThan(PUNCH);
    expect(LET_GO).toBeGreaterThan(HOLD_WIND);
    // D1: the drag starts at 0.96, the knee at 1.07 (46% through the drag), they meet at 1.20.
    expect(DRAG_GO).toBe(0.96);
    expect(KNEE_START).toBe(1.07);
    expect(KNEE_HIT).toBe(1.20);
    const kneeOverlapPct = ((KNEE_START - DRAG_GO) / (KNEE_HIT - DRAG_GO)) * 100;
    expect(kneeOverlapPct).toBeGreaterThanOrEqual(35);
    expect(kneeOverlapPct).toBeLessThanOrEqual(60);
    expect(CATCH_L).toBeLessThan(CLINCH);

    // D6: trunkPitch steps further on every 16 ms frame from 960 ms to the knee than on the frame before.
    let prevStep = 0;
    for (let t = DRAG_GO + 0.016; t <= KNEE_HIT + 1e-6; t += 0.016) {
      const stepVal = trunkPitch(t) - trunkPitch(t - 0.016);
      expect(stepVal, `trunkPitch step at ${(t * 1000).toFixed(0)} ms`).toBeGreaterThan(prevStep);
      prevStep = stepVal;
    }

    const vKeys = faceDent.victim;
    // His root stops moving at 1.06 (still through the knee and pop-up for the handoff).
    expect(vKeys[vKeys.length - 1]!.t).toBeLessThanOrEqual(THROWN - ROOT_STILL);
    expect(vKeys[vKeys.length - 1]!.pull).toBeCloseTo(vKeys[vKeys.length - 2]!.pull!, 9);
    // The first key leaves a kneeling man on his knees for the hand to take his collar; every key from the grab on stands
    // him up (and changes nothing for a man on his feet): he is never folded onto his knees again.
    expect('kneel' in vKeys[0]!.shape).toBe(false);
    for (const k of vKeys.slice(1)) {
      expect(k.shape.kneel, `kneel at ${k.t}`).toBe(0);
      expect(k.shape.drop ?? 0, `drop at ${k.t}`).toBeLessThanOrEqual(0.08);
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

  it('keys every required catalog sound, no shake, no fov, one kick at each of the two blows, a blunt head kill that bursts the head, and no slow motion', () => {
    const at = (t: number): Cue[] => faceDent.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    for (const [soundId, cueT] of REQUIRED_SOUNDS) {
      expect(isSound(soundId), `catalog has ${soundId}`).toBe(true);
      if (soundId === 'player_footstep') {
        expect(at(cueT).some(c => 'call' in c && c.call === 'step'), `step cue at ${cueT}`).toBe(true);
      } else {
        expect(at(cueT).some(c => 'sound' in c && c.sound === soundId), `${soundId} at ${cueT}`).toBe(true);
      }
    }
    // Every sound the scene plays is the catalog's.
    for (const c of faceDent.cues) if ('sound' in c) expect(isSound(c.sound), `catalog has ${c.sound}`).toBe(true);
    // Cues are in non-decreasing time order.
    for (let i = 1; i < faceDent.cues.length; i++) {
      expect(faceDent.cues[i]!.t).toBeGreaterThanOrEqual(faceDent.cues[i - 1]!.t);
    }
    // The camera: no trauma shake, no fov punch, and exactly one kick at each blow.
    expect(faceDent.cues.filter(c => 'shake' in c)).toEqual([]);
    expect(faceDent.cues.filter(c => 'fov' in c)).toEqual([]);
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
    expect(SEIZE.pose).toBe('fencing');
    expect(SEIZE.skipTonic).toBeFalsy();
  });
});

describe('the camera options the face dent added to the core (opt-in)', () => {
  it('only the designated scenes opt into height tracking or camera rise', () => {
    for (const s of SCENES) {
      // The head chop opts in too (its eye's height is his head's, and it bursts the head itself), and so do the three gags.
      if (s === faceDent || ['headChop', 'fingerGun', 'handshake', 'pullStart'].includes(s.id) || s.grip) continue;
      // The Gaff's four trail the look a little: he comes in fast (scenes/gaff.ts).
      if (s.haul) continue;
      if (s === backhand) {
        expect(s.follow).toBe(0.055);
        expect(levelAt(s, s.killAt)).toBeGreaterThan(0);
        expect(s.kill?.headBurst).toBeUndefined();
        continue;
      }
      if (s.fours) expect(s.kill?.headBurst === true, s.id).toBe(s.kill?.region === 'head');
      else if (['furrowChop', 'furrowTwist', 'pistol', 'floorPistol'].includes(s.id)) expect(s.kill?.headBurst).toBe(true);
      else expect(s.kill?.headBurst, `${s.id} headBurst`).toBeUndefined();
      if (!s.fours && (s.id.startsWith('claymore') || s.id.startsWith('furrow'))) {
        expect(riseAt(s, s.length), s.id).toBe(1);
        continue;
      }
      if (s.id === 'pistol' || s.id === 'floorPistol') expect(s.follow).toBe(0.05);
      else if (s.id === 'takedownBrute') expect(s.follow).toBe(0.045);
      else if (s.id === 'katanaBehead') expect(s.follow).toBe(0.085);
      else expect(s.follow, `${s.id} follow`).toBeUndefined();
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
    const bloodPunch = vi.fn();
    Object.assign(ctx, { fx: Object.create(ctx.fx, { bloodPunch: { value: bloodPunch } }) });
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
      position: new THREE.Vector3(0, 0, 6),
      eye: new THREE.Vector3(0, 1.62, 6),
      forward: new THREE.Vector3(0, 0, -1),
      velocity: new THREE.Vector3(),
      yaw: 0, pitch: opts.surrendered ? -0.32 : -0.12, alive: true, state: 'ground', parked: false, grace: 0,
      health: 100, maxHealth: 100, armor: 10, maxArmor: 100,
      park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
      carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.62, p.z); },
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
    const lastKneePadView = new THREE.Vector3();
    let kneePadPosed = false;
    const kneePadScratch = new THREE.Vector3();
    (ctx as unknown as { viewmodel: unknown }).viewmodel = {
      execHands: hands,
      toView: (w: THREE.Vector3, out: THREE.Vector3) => {
        out.copy(w).applyMatrix4(cam.matrixWorldInverse);
        const k = Math.tan((viewCam.fov * Math.PI) / 360) / Math.tan((cam.fov * Math.PI) / 360);
        out.x *= k;
        out.y *= k;
        return out.applyMatrix4(viewCam.matrixWorld);
      },
      poseExecKnee: (kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive?: number, straight?: boolean) => {
        kneePadScratch.set(0, 0, 0);
        legs.poseExecKnee(kneecapView, kneePadScratch, drive, straight);
        if (outKneecapView) outKneecapView.copy(kneePadScratch);
        lastKneePadView.copy(kneePadScratch.lengthSq() > 1e-6 ? kneePadScratch : kneecapView);
        kneePadPosed = true;
      },
      clearExecLeg: () => {
        kneePadPosed = false;
        legs.clearExecLeg();
      },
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
    s.e.yaw = 0;
    if (opts.surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }

    const step = (dt = 1 / 60) => {
      kneePadPosed = false;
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

    return {
      ctx, gore, player, x, s, legs, hands, cam, viewCam, soundEvents, shakes, kicks, holsteredCalls, scales, takeDamage,
      step, start, seizure, bloodPunch,
      kneePad: () => ({ posed: kneePadPosed, view: lastKneePadView.clone() }),
    };
  }

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: every Section 11 machine check`, async () => {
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
      const viewToWorld = (p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 => {
        out.copy(p).applyMatrix4(h.viewCam.matrixWorldInverse);
        const k = Math.tan((h.cam.fov * Math.PI) / 360) / Math.tan((h.viewCam.fov * Math.PI) / 360);
        out.x *= k;
        out.y *= k;
        return out.applyMatrix4(h.cam.matrixWorld);
      };
      const worldToScr = (w: THREE.Vector3): [number, number] => {
        const p = w.clone().project(h.cam);
        return [(p.x + 1) * 50, (1 - p.y) * 50];
      };
      const prevBonePos = LIVE_BONES.map(() => new THREE.Vector3());
      const curBonePos = new THREE.Vector3();
      const stillStreak = LIVE_BONES.map(() => 0);
      const maxStill = LIVE_BONES.map(() => 0);
      let hasPrev = false;

      const thigh = h.legs.root.children.filter(c => c.name === 'thigh')[1]!;
      const shin = h.legs.root.children.filter(c => c.name === 'shin')[1]!;
      const hipView = new THREE.Vector3();
      const segLine = new THREE.Line3();
      const near = new THREE.Vector3();
      const eyeView = new THREE.Vector3();
      let hipHighest = -Infinity;
      let thighNearest = Infinity;
      let legFrames = 0;

      const tanHalf = Math.tan(THREE.MathUtils.degToRad(h.viewCam.fov / 2));
      let sleeveSeen = 0;
      let sleeveSeenAt = NaN;
      let sleeveLastAt = NaN;
      const sleeveEnd = new THREE.Vector3();

      const eyeAtKnee = new THREE.Vector3();
      const awayAtKnee = new THREE.Vector3();
      let deadSeen = false;

      const HAND = [HB.hips, HB.chest, HB.head, HB.shinL, HB.shinR] as const;
      const track: { t: number; alive: boolean; p: THREE.Vector3[] }[] = [];
      let chestUpMin = Infinity;
      const phases: string[] = [];
      let handMoved = 0;
      const handPrev = new THREE.Vector3();
      const trace: string[] = [];

      interface FrameSnap {
        t: number;
        alive: boolean;
        eye: THREE.Vector3;
        playerPos: THREE.Vector3;
        camDir: THREE.Vector3;
        pitchDeg: number;
        root: THREE.Vector3;
        hips: THREE.Vector3;
        chest: THREE.Vector3;
        chestScr: [number, number];
        chestBackDeg: number;
        chestUp: number;
        head: THREE.Vector3;
        headScr: [number, number];
        face: THREE.Vector3;
        stump: THREE.Vector3;
        stumpScr: [number, number];
        handL: THREE.Vector3;
        handR: THREE.Vector3;
        elbowL: THREE.Vector3;
        elbowR: THREE.Vector3;
        footL: THREE.Vector3;
        footR: THREE.Vector3;
        kneeL: THREE.Vector3;
        kneeR: THREE.Vector3;
        collar: THREE.Vector3;
        palmL: THREE.Vector3;
        palmR: THREE.Vector3;
        palmLScr: [number, number];
        palmRScr: [number, number];
        qL: THREE.Quaternion;
        qR: THREE.Quaternion;
        shownL: boolean;
        shownR: boolean;
        vmElbowL: THREE.Vector3;
        vmElbowR: THREE.Vector3;
        vmWristL: THREE.Vector3;
        vmWristR: THREE.Vector3;
        kneePosed: boolean;
        kneePadW: THREE.Vector3;
        kneePadScr: [number, number];
        kneeOccluded: boolean;
        alivePlates: number;
      }
      const frames: FrameSnap[] = [];
      const floorY = h.s.e.char.root.position.y;
      const victimFwd = h.player.position.clone().sub(h.s.e.position).setY(0).normalize();
      const OCCLUDE_BONES = [
        HB.hips, HB.spine, HB.chest, HB.thighL, HB.thighR, HB.shinL, HB.shinR,
        HB.upperArmL, HB.upperArmR, HB.foreArmL, HB.foreArmR, HB.handL, HB.handR,
      ] as const;

      const seizeSeconds = (SEIZE.tonic ?? 0) + (SEIZE.clonic ?? 0) + (SEIZE.fade ?? 0);
      const totalFrames = Math.ceil((LENGTH + 0.2 + seizeSeconds) * 60);
      for (let f = 0; f < totalFrames; f++) {
        h.step(dt);
        const t = h.ctx.time.elapsed - startElapsed;
        if (h.legs.root.visible && thigh.visible) {
          legFrames++;
          hipView.copy(thigh.position);
          const edge = Math.abs(hipView.z) * Math.tan(THREE.MathUtils.degToRad(h.viewCam.fov / 2));
          if (hipView.z < -0.02) hipHighest = Math.max(hipHighest, hipView.y / edge);
          segLine.set(thigh.position, shin.position).closestPointToPoint(eyeView, true, near);
          thighNearest = Math.min(thighNearest, near.length());
        }
        if (h.hands.owns && t >= GRAB && t < DRAW) {
          for (const side of ['L', 'R'] as const) {
            const hand = side === 'L' ? h.hands.L : h.hands.R;
            if (!hand.shown) continue;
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

        if (t <= LENGTH + 0.05) {
          const camDir = h.cam.getWorldDirection(new THREE.Vector3());
          const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, camDir.y))));
          const chestQ = bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion());
          const chestYAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(chestQ);
          const chestBackDeg = THREE.MathUtils.radToDeg(Math.atan2(-chestYAxis.dot(victimFwd), chestYAxis.y));
          const chestUpVal = new THREE.Vector3(0, 0, 1).applyQuaternion(chestQ).y;
          const headW = at(HB.head);
          const faceW = victimFaceWorld(h.s.e.char, new THREE.Vector3());
          const chestW = at(HB.chest);
          const stumpW = at(HB.head);
          const collarW = victimPoint(h.s.e.char, 'collar', undefined, new THREE.Vector3())
            .add(new THREE.Vector3(-0.035, 0.02, 0.06).applyAxisAngle(new THREE.Vector3(0, 1, 0), h.s.e.yaw));
          const palmLV = palmOf(h.hands.L.position, h.hands.L.quaternion, new THREE.Vector3());
          const palmRV = palmOf(h.hands.R.position, h.hands.R.quaternion, new THREE.Vector3());
          const palmLW = viewToWorld(palmLV);
          const palmRW = viewToWorld(palmRV);
          const vmElbowL = viewToWorld(h.hands.arm('L').bones[1]!.position.clone());
          const vmElbowR = viewToWorld(h.hands.arm('R').bones[1]!.position.clone());
          const vmWristL = viewToWorld(h.hands.L.position.clone());
          const vmWristR = viewToWorld(h.hands.R.position.clone());
          const kp = h.kneePad();
          const kneePadW = kp.posed ? viewToWorld(kp.view) : new THREE.Vector3();
          const kneePadScr: [number, number] = kp.posed ? worldToScr(kneePadW) : [NaN, NaN];
          let kneeOccluded = false;
          if (kp.posed) {
            const ray = kneePadW.clone().sub(h.player.eye);
            const len = ray.length();
            if (len > 0.05) {
              const dir = ray.clone().divideScalar(len);
              for (const b of OCCLUDE_BONES) {
                const bp = at(b).sub(h.player.eye);
                const proj = bp.dot(dir);
                if (proj > 0.05 && proj < len - 0.08) {
                  const perp = bp.addScaledVector(dir, -proj).length();
                  if (perp < 0.08) { kneeOccluded = true; break; }
                }
              }
            }
          }
          const plates = (h.s.e as unknown as { plates?: readonly { hp: number }[] }).plates ?? [];
          const alivePlates = plates.filter(pl => pl.hp > 0).length;

          frames.push({
            t, alive: h.s.e.alive, eye: h.player.eye.clone(), playerPos: h.player.position.clone(), camDir, pitchDeg,
            root: h.s.e.char.root.position.clone(), hips: at(HB.hips), chest: chestW, chestScr: worldToScr(chestW),
            chestBackDeg, chestUp: chestUpVal, head: headW, headScr: worldToScr(headW), face: faceW,
            stump: stumpW, stumpScr: worldToScr(stumpW),
            handL: at(HB.handL), handR: at(HB.handR), elbowL: at(HB.foreArmL), elbowR: at(HB.foreArmR),
            footL: at(HB.footL), footR: at(HB.footR), kneeL: at(HB.shinL), kneeR: at(HB.shinR), collar: collarW,
            palmL: palmLW, palmR: palmRW, palmLScr: worldToScr(palmLW), palmRScr: worldToScr(palmRW),
            qL: h.hands.L.quaternion.clone(), qR: h.hands.R.quaternion.clone(),
            shownL: h.hands.L.shown, shownR: h.hands.R.shown,
            vmElbowL, vmElbowR, vmWristL, vmWristR,
            kneePosed: kp.posed, kneePadW, kneePadScr, kneeOccluded, alivePlates,
          });
        }

        if (TRACE && t <= LENGTH + 0.05) {
          const fr = frames[frames.length - 1]!;
          const pl = h.hands.L.shown ? h.hands.L.position.length() : NaN;
          const pr = h.hands.R.shown ? h.hands.R.position.length() : NaN;
          trace.push([
            t.toFixed(3), fr.alive ? 'A' : 'D',
            `eye z${(fr.eye.z - 4).toFixed(2)} y${fr.eye.y.toFixed(2)} p${fr.pitchDeg.toFixed(1)}`,
            `head z${(fr.head.z - 4).toFixed(2)} y${fr.head.y.toFixed(2)} scr ${fr.headScr[0].toFixed(1)},${fr.headScr[1].toFixed(1)}`,
            `hips z${(fr.hips.z - 4).toFixed(2)} y${fr.hips.y.toFixed(2)}`,
            `feet y${(fr.footL.y - floorY).toFixed(2)},${(fr.footR.y - floorY).toFixed(2)}`,
            `chestBack ${fr.chestBackDeg.toFixed(1)}`,
            `wrist ${pl.toFixed(2)},${pr.toFixed(2)}`,
            fr.kneePosed ? `knee y${(fr.kneePadW.y - floorY).toFixed(2)} scr ${fr.kneePadScr[0].toFixed(1)},${fr.kneePadScr[1].toFixed(1)}` : '',
          ].join('  '));
        }
      }

      const m = faceDentMetrics;
      const mode = surrendered ? 'kneel' : 'stand';
      const atTime = (sec: number): FrameSnap => {
        let best = frames[0]!;
        let bestD = Infinity;
        for (const fr of frames) {
          const d = Math.abs(fr.t - sec);
          if (d < bestD) { bestD = d; best = fr; }
        }
        return best;
      };
      const inWin = (a: number, b: number): FrameSnap[] => frames.filter(fr => fr.t >= a - 0.004 && fr.t <= b + 0.004);
      const firstAtOrAfter = (sec: number): FrameSnap => frames.find(fr => fr.t >= sec - 1e-4) ?? frames[frames.length - 1]!;
      const lastBefore = (sec: number): FrameSnap => {
        const list = frames.filter(fr => fr.t < sec - 0.004);
        return list[list.length - 1] ?? frames[0]!;
      };

      // ---- Compute every Section 11 check value ----
      // J1, J2
      const j1Rise = m.joltHipRiseM;
      const j2Snap = m.joltBackDeg;

      // J3: fencing posture 544..800 ms; 592..752 ms
      const j3Frames = inWin(0.544, 0.800);
      const j3MinApart = Math.min(...j3Frames.map(fr => fr.handL.distanceTo(fr.handR)));
      const j3DiffCount = j3Frames.filter(fr => Math.abs(fr.handL.y - fr.handR.y) >= 0.08).length;
      const j3Mid = inWin(0.592, 0.752);
      const j3RightAboveElbow = Math.min(...j3Mid.map(fr => fr.handR.y - fr.elbowR.y));
      const j3WristsAboveHips = j3Mid.every(fr => fr.handL.y - fr.hips.y >= 0.30 && fr.handR.y - fr.hips.y >= 0.30);

      // J4: victimStill
      const j4EngineStill = h.x.metrics.victimStill;
      const j4BoneStill = Math.max(...maxStill);

      // J5: palms >= 0.30 m from head 500..700 ms; player step 440..600 < 0.03 m
      const j5Frames = inWin(0.500, 0.700);
      const j5MinPalmHead = Math.min(...j5Frames.flatMap(fr => [
        fr.shownL ? fr.palmL.distanceTo(fr.head) : Infinity,
        fr.shownR ? fr.palmR.distanceTo(fr.head) : Infinity,
      ]));
      const f440 = atTime(0.44), f600 = atTime(0.60);
      const j5PlayerStep = Math.hypot(f600.playerPos.x - f440.playerPos.x, f600.playerPos.z - f440.playerPos.z);

      // R1: root travel away 440..820 >= 0.24; each ankle > 0.09 in 500..900; each foot travel >= 0.25 in 440..900
      const f820 = atTime(0.82);
      const r1RootTravel = (f440.root.clone().sub(f820.root)).dot(victimFwd);
      const r1AnkleWin = inWin(0.500, 0.900);
      const r1LeftLiftMax = Math.max(...r1AnkleWin.map(fr => fr.footL.y - floorY));
      const r1RightLiftMax = Math.max(...r1AnkleWin.map(fr => fr.footR.y - floorY));
      const r1FootWin = inWin(0.440, 0.900);
      let r1FootLTravel = 0, r1FootRTravel = 0;
      for (let i = 1; i < r1FootWin.length; i++) {
        r1FootLTravel += Math.hypot(r1FootWin[i]!.footL.x - r1FootWin[i - 1]!.footL.x, r1FootWin[i]!.footL.z - r1FootWin[i - 1]!.footL.z);
        r1FootRTravel += Math.hypot(r1FootWin[i]!.footR.x - r1FootWin[i - 1]!.footR.x, r1FootWin[i]!.footR.z - r1FootWin[i - 1]!.footR.z);
      }

      // R2: max eye-to-head 540..700 >= 0.95
      const r2MaxDist = Math.max(...inWin(0.540, 0.700).map(fr => fr.eye.distanceTo(fr.head)));

      // R3: chest back of upright at 800 >= 20 deg
      const r3ChestBack = atTime(0.800).chestBackDeg;

      // R4: at 656 ms head down 38..50, chest down 60..76
      const f656 = atTime(0.656);

      // N1: kneeling hips rise 150..190 <= 0.10; 150..350 >= 0.30; left palm to collar 150..400 <= 2 cm
      const f150 = atTime(0.150), f190 = atTime(0.190), f350 = atTime(0.350);
      const n1Rise190 = f190.hips.y - f150.hips.y;
      const n1Rise350 = f350.hips.y - f150.hips.y;
      const n1CollarMaxCm = Math.max(...inWin(0.167, 0.400).map(fr => fr.palmL.distanceTo(fr.collar) * 100));

      // C2: at 944 ms palms within 4 pts, across 39..49, down 30..42; head down 38..48; chestBack >= 8
      const f944 = atTime(0.944);
      const c2PalmApart = Math.hypot(f944.palmLScr[0] - f944.palmRScr[0], f944.palmLScr[1] - f944.palmRScr[1]);

      // C3: elbows apart 880..1056 in 0.20..0.30; at 1152 and 1184 in 0.31..0.42; both always below wrists
      const c3Early = inWin(0.880, 1.056);
      const c3EarlyDists = c3Early.map(fr => fr.vmElbowL.distanceTo(fr.vmElbowR));
      const c3EarlyMin = Math.min(...c3EarlyDists), c3EarlyMax = Math.max(...c3EarlyDists);
      const c3At1152 = atTime(1.152).vmElbowL.distanceTo(atTime(1.152).vmElbowR);
      const c3At1184 = atTime(1.184).vmElbowL.distanceTo(atTime(1.184).vmElbowR);
      const c3All = inWin(0.880, 1.184);
      const c3ElbowsBelow = c3All.every(fr => fr.vmElbowL.y < fr.vmWristL.y && fr.vmElbowR.y < fr.vmWristR.y);

      // C4: 1120..1184 head down below both palms by >= 7 pts
      const c4Frames = inWin(1.120, 1.184);
      const c4MinMargin = Math.min(...c4Frames.map(fr => fr.headScr[1] - Math.max(fr.palmLScr[1], fr.palmRScr[1])));

      // H1: 880..1200 seconds chest within 8 deg of upright <= 0.11 s; going forward every frame of them
      const h1Frames = inWin(0.880, 1.200);
      const h1UprightIdx: number[] = [];
      for (let i = 0; i < h1Frames.length; i++) if (Math.abs(h1Frames[i]!.chestBackDeg) <= 8) h1UprightIdx.push(i);
      const h1UprightSec = h1UprightIdx.length * dt;
      let h1WorstBackStep = 0;
      for (const i of h1UprightIdx) {
        if (i > 0) h1WorstBackStep = Math.max(h1WorstBackStep, h1Frames[i]!.chestBackDeg - h1Frames[i - 1]!.chestBackDeg);
      }

      // D3: head height falls every frame 1056..knee; face-to-knee gap shrinks every frame 1088..knee
      const d3HeadFrames = frames.filter(fr => fr.t >= 1.056 - 0.004 && fr.t <= KNEE_HIT + 0.004);
      let d3HeadFalls = true;
      for (let i = 1; i < d3HeadFrames.length; i++) {
        if (d3HeadFrames[i]!.head.y >= d3HeadFrames[i - 1]!.head.y) d3HeadFalls = false;
      }
      const d3GapFrames = frames.filter(fr => fr.t >= 1.088 - 0.004 && fr.t < KNEE_HIT - 0.004 && fr.kneePosed);
      const d3Gaps = d3GapFrames.map(fr => fr.face.distanceTo(fr.kneePadW));
      let d3GapShrinks = d3Gaps.length >= 2;
      for (let i = 1; i < d3Gaps.length; i++) {
        if (d3Gaps[i]! >= d3Gaps[i - 1]!) d3GapShrinks = false;
      }

      // D4: pre-contact frames with knee pad on screen (down < 99.5) >= 3, higher on each, across 44..56, unoccluded
      const d4Frames = frames.filter(fr => fr.t < KNEE_HIT - 0.004 && fr.kneePosed && fr.kneePadScr[1] < 99.5);
      let d4HigherEach = d4Frames.length >= 2;
      for (let i = 1; i < d4Frames.length; i++) {
        if (d4Frames[i]!.kneePadScr[1] >= d4Frames[i - 1]!.kneePadScr[1]) d4HigherEach = false;
      }
      const d4AcrossOk = d4Frames.every(fr => fr.kneePadScr[0] >= 44 && fr.kneePadScr[0] <= 56);
      const d4Clear = d4Frames.every(fr => !fr.kneeOccluded);

      // D5: head down % at 960, last frame before knee, at kill, max up step from 960, down on last 3 frames
      const f960 = atTime(0.960);
      const fPreKnee = lastBefore(KNEE_HIT);
      const d5Win = frames.filter(fr => fr.t >= 0.960 - 0.004 && fr.t < KNEE_HIT - 0.004);
      let d5MaxUp = 0;
      for (let i = 1; i < d5Win.length; i++) {
        d5MaxUp = Math.max(d5MaxUp, d5Win[i - 1]!.headScr[1] - d5Win[i]!.headScr[1]);
      }
      const d5Tail = [...d5Win.slice(-3).map(fr => fr.headScr[1]), m.headAtKnee[1]];
      let d5Last3Down = d5Tail.length >= 4;
      for (let i = 1; i < d5Tail.length; i++) {
        if (d5Tail[i]! <= d5Tail[i - 1]!) d5Last3Down = false;
      }

      // D6: chest bone turn 1136..1200 >= 22 deg, 960..1024 >= 9 deg (interpolated at exact timestamps)
      const chestBackAt = (sec: number): number => {
        let hi = frames.findIndex(fr => fr.t >= sec);
        if (hi <= 0) return frames[0]!.chestBackDeg;
        const a = frames[hi - 1]!, b = frames[hi]!;
        const u = (sec - a.t) / Math.max(1e-6, b.t - a.t);
        return a.chestBackDeg + (b.chestBackDeg - a.chestBackDeg) * u;
      };
      const f1200 = atTime(1.200);
      const d6First64 = chestBackAt(0.960) - chestBackAt(1.024);
      const d6Last64 = chestBackAt(1.136) - chestBackAt(1.200);

      // D7: head drop 960..kill >= 0.28 m; chest turn 960..kill >= 65 deg; player travel back 960..1152 >= 0.45 m; fastest >= 3.5 m/s
      const d7HeadDrop = f960.head.y - f1200.head.y;
      const d7ChestTurn = f960.chestBackDeg - f1200.chestBackDeg;
      const f1152 = atTime(1.152);
      const d7PlayerBack = (f1152.playerPos.clone().sub(f960.playerPos)).dot(victimFwd);
      const d7BackWin = inWin(0.960, 1.152);
      let d7FastestBack = 0;
      for (let i = 1; i < d7BackWin.length; i++) {
        const v = (d7BackWin[i]!.playerPos.clone().sub(d7BackWin[i - 1]!.playerPos)).dot(victimFwd) / dt;
        d7FastestBack = Math.max(d7FastestBack, v);
      }

      // K1: look below level 800..1088 in 14.5..18.5 & spread < 0.5; first frame >= 1184 in 28..32; max before 1700 <= 32
      const k1Hold = inWin(0.800, 1.088).map(fr => -fr.pitchDeg);
      const k1Min = Math.min(...k1Hold), k1Max = Math.max(...k1Hold), k1Spread = k1Max - k1Min;
      const k1At1184 = -firstAtOrAfter(1.184).pitchDeg;
      const k1MaxBefore1700 = Math.max(...inWin(0.0, 1.700).map(fr => -fr.pitchDeg));

      // K5: 1200..1328 knee pad on screen across 43..53, down 60..84
      const k5Frames = inWin(1.200, 1.328).filter(fr => fr.kneePosed);
      const k5AcrossMin = Math.min(...k5Frames.map(fr => fr.kneePadScr[0]));
      const k5AcrossMax = Math.max(...k5Frames.map(fr => fr.kneePadScr[0]));
      const k5DownMin = Math.min(...k5Frames.map(fr => fr.kneePadScr[1]));
      const k5DownMax = Math.max(...k5Frames.map(fr => fr.kneePadScr[1]));

      // K6: eye drop 880..960 >= 0.04; rise 1088..1200 >= 0.06; player move 1152..1200 < 0.03
      const eyeYAt = (sec: number): number => {
        const hi = frames.findIndex(fr => fr.t >= sec);
        if (hi <= 0) return frames[0]!.eye.y;
        const a = frames[hi - 1]!, b = frames[hi]!;
        const u = (sec - a.t) / Math.max(1e-6, b.t - a.t);
        return a.eye.y + (b.eye.y - a.eye.y) * u;
      };
      const k6Drop = eyeYAt(0.880) - eyeYAt(0.960);
      const k6Rise = eyeYAt(1.200) - eyeYAt(1.088);
      const k6Move = Math.hypot(f1200.playerPos.x - f1152.playerPos.x, f1200.playerPos.z - f1152.playerPos.z);

      // P1: palm move <= 3 cm and hand turn <= 15 deg from pre-knee to knee; highest palm after 1250 > 60% down; after 1280 none above 95%
      const p1PalmMoveCm = Math.max(f1200.palmL.distanceTo(fPreKnee.palmL), f1200.palmR.distanceTo(fPreKnee.palmR)) * 100;
      const p1TurnDeg = Math.max(
        THREE.MathUtils.radToDeg(f1200.qL.angleTo(fPreKnee.qL)),
        THREE.MathUtils.radToDeg(f1200.qR.angleTo(fPreKnee.qR)),
      );
      const p1After1250 = frames.filter(fr => fr.t >= 1.250 && fr.t < DRAW);
      const p1HighestPalm = Math.min(...p1After1250.flatMap(fr => [
        fr.shownL ? fr.palmLScr[1] : Infinity,
        fr.shownR ? fr.palmRScr[1] : Infinity,
      ]));
      const p1Above95After1280 = frames.filter(fr => fr.t >= 1.280 && fr.t < DRAW && (
        (fr.shownL && fr.palmLScr[1] < 95) || (fr.shownR && fr.palmRScr[1] < 95)
      )).length;

      // P2: frame stump highest in 1330..1420: across 44..58, down 43..57, look 0..6 deg below level
      const p2Win = inWin(1.330, 1.420);
      let p2Peak = p2Win[0]!;
      for (const fr of p2Win) if (fr.stump.y > p2Peak.stump.y) p2Peak = fr;
      const p2LookDown = -p2Peak.pitchDeg;

      // P3: 1200..1600 longest hips slower than 0.3 m/s vertically <= 0.05 s; look never above level
      const p3Win = inWin(1.200, 1.600);
      let p3SlowRun = 0, p3SlowMax = 0;
      for (let i = 1; i < p3Win.length; i++) {
        const vy = Math.abs(p3Win[i]!.hips.y - p3Win[i - 1]!.hips.y) / dt;
        if (vy < 0.3) { p3SlowRun += dt; p3SlowMax = Math.max(p3SlowMax, p3SlowRun); }
        else p3SlowRun = 0;
      }
      const p3MaxPitchDeg = Math.max(...frames.filter(fr => fr.t >= 1.200).map(fr => fr.pitchDeg));

      // P4: first frame >= 1300: wrists heights >= 0.12 apart; hips speed up 0.8..2.2 m/s; feet off floor >= 0.12 m
      const p4Idx = frames.findIndex(fr => fr.t >= 1.300 - 1e-4);
      const f1300 = frames[p4Idx]!;
      const f1300Prev = frames[Math.max(0, p4Idx - 1)]!;
      const p4WristDiff = Math.abs(f1300.handL.y - f1300.handR.y);
      const p4HipsUpMps = (f1300.hips.y - f1300Prev.hips.y) / dt;
      const p4FeetOffFloor = Math.min(f1300.footL.y, f1300.footR.y) - floorY;

      // P5: plate bursts 1200..2400 == 0
      const p5Bursts = fPreKnee.alivePlates - frames[frames.length - 1]!.alivePlates;

      // F1: handedOver, biggest speed jump <= 0.6 m/s
      const dead = track.findIndex(r => !r.alive);
      const vel = (i: number, b: number) => track[i]!.p[b]!.clone().sub(track[i - 1]!.p[b]!).divideScalar(dt);
      let f1Jump = 0, f1JumpBone = -1;
      if (dead >= 2) {
        for (let b = 0; b < HAND.length; b++) {
          const d = vel(dead, b).distanceTo(vel(dead - 1, b));
          if (d > f1Jump) { f1Jump = d; f1JumpBone = HAND[b]!; }
        }
      }

      // F2 & S1 & S2
      const f2000 = atTime(2.000);
      const fEnd = frames[frames.length - 1]!;
      const s1HigherWrist = Math.max(f2000.handL.y, f2000.handR.y) - floorY;
      const s1HigherKnee = Math.max(f2000.kneeL.y, f2000.kneeR.y) - floorY;

      // W: Weight (section 7.2)
      const wMain = inWin(0.440, 1.200);
      const wMinAnkleMax = Math.max(...wMain.map(fr => Math.min(fr.footL.y, fr.footR.y) - floorY));
      const wMaxAnkle = Math.max(...wMain.map(fr => Math.max(fr.footL.y, fr.footR.y) - floorY));
      const wHipsMin = Math.min(...wMain.map(fr => fr.hips.y - floorY));
      const wHipsMax = Math.max(...wMain.map(fr => fr.hips.y - floorY));
      const wDrag = inWin(0.960, 1.200);
      const wDragBothAnklesMax = Math.max(...wDrag.map(fr => Math.max(fr.footL.y, fr.footR.y) - floorY));
      const wPop = inWin(1.200, 1.300);
      let wPopHipsRiseEvery = true;
      for (let i = 1; i < wPop.length; i++) {
        if (wPop[i]!.hips.y <= wPop[i - 1]!.hips.y) wPopHipsRiseEvery = false;
      }

      // CAM: Camera turn rate (deg/s) by window
      const camRateWin = (a: number, b: number): number => {
        const list = inWin(a, b);
        let best = 0;
        for (let i = 1; i < list.length; i++) {
          const deg = THREE.MathUtils.radToDeg(Math.acos(Math.max(-1, Math.min(1, list[i]!.camDir.dot(list[i - 1]!.camDir)))));
          best = Math.max(best, deg / dt);
        }
        return best;
      };
      const camR1 = camRateWin(0.500, 0.820);
      const camR2 = camRateWin(0.820, 1.088);
      const camR3 = camRateWin(1.088, 1.190);
      const camR4 = camRateWin(1.190, 1.270);
      const camR5 = camRateWin(1.270, 1.700);
      const camR6 = camRateWin(1.700, 2.400);

      // E: Engine camNearest, wristL, wristR
      const eCamNearest = h.x.metrics.camNearest;
      const eWristL = h.x.metrics.wristL;
      const eWristR = h.x.metrics.wristR;

      const summary = {
        mode,
        J1: { hipRiseM: +j1Rise.toFixed(3), pass: j1Rise >= 0.05 },
        J2: { chestSnapDeg: +j2Snap.toFixed(1), pass: j2Snap >= 22 },
        J3: { minApartM: +j3MinApart.toFixed(3), diffCount: j3DiffCount, totalFrames: j3Frames.length, rightAboveElbowM: +j3RightAboveElbow.toFixed(3), wristsAboveHips: j3WristsAboveHips, pass: j3MinApart >= 0.9 && j3DiffCount >= 8 && j3RightAboveElbow >= 0.15 && j3WristsAboveHips },
        J4: { victimStillS: +j4EngineStill.toFixed(3), worstBoneStillS: +j4BoneStill.toFixed(3), pass: j4EngineStill < 0.15 && j4BoneStill <= 0.15 },
        J5: { minPalmHeadM: +j5MinPalmHead.toFixed(3), playerStepM: +j5PlayerStep.toFixed(3), pass: j5MinPalmHead >= 0.30 && j5PlayerStep < 0.03 },
        R1: { rootTravelM: +r1RootTravel.toFixed(3), leftLiftMaxM: +r1LeftLiftMax.toFixed(3), rightLiftMaxM: +r1RightLiftMax.toFixed(3), footLTravelM: +r1FootLTravel.toFixed(3), footRTravelM: +r1FootRTravel.toFixed(3), pass: r1RootTravel >= 0.24 && r1LeftLiftMax > 0.09 && r1RightLiftMax > 0.09 && r1FootLTravel >= 0.25 && r1FootRTravel >= 0.24 },
        R2: { maxEyeHeadM: +r2MaxDist.toFixed(3), pass: r2MaxDist >= 0.95 },
        R3: { chestBackAt800Deg: +r3ChestBack.toFixed(1), pass: r3ChestBack >= 20 },
        R4: { headDown656: +f656.headScr[1].toFixed(1), chestDown656: +f656.chestScr[1].toFixed(1), pass: f656.headScr[1] >= 38 && f656.headScr[1] <= 50 && f656.chestScr[1] >= 60 && f656.chestScr[1] <= 76 },
        N1: surrendered ? { rise190M: +n1Rise190.toFixed(3), rise350M: +n1Rise350.toFixed(3), collarMaxCm: +n1CollarMaxCm.toFixed(2), pass: n1Rise190 <= 0.10 && n1Rise350 >= 0.30 && n1CollarMaxCm <= 2.0 } : null,
        C1: { palmOffSkullMaxCm: +m.palmOffSkullMaxCm.toFixed(2), palmStackMinCm: +m.palmStackMinCm.toFixed(2), forearmSideMinCm: +m.forearmSideMinCm.toFixed(2), palmReachMaxM: +m.palmReachMaxM.toFixed(3), sleeveSeen, pass: m.palmOffSkullMaxCm <= 3.0 && m.palmStackMinCm >= 1.0 && m.forearmSideMinCm >= 3.0 && m.palmReachMaxM <= 0.69 && sleeveSeen === 0 },
        C2: { palmL: f944.palmLScr.map(v => +v.toFixed(1)), palmR: f944.palmRScr.map(v => +v.toFixed(1)), palmApart: +c2PalmApart.toFixed(1), headDown: +f944.headScr[1].toFixed(1), chestBackDeg: +f944.chestBackDeg.toFixed(1), pass: c2PalmApart <= 4 && f944.palmLScr[0] >= 39 && f944.palmLScr[0] <= 49 && f944.palmRScr[0] >= 39 && f944.palmRScr[0] <= 49 && f944.palmLScr[1] >= 30 && f944.palmLScr[1] <= 42 && f944.palmRScr[1] >= 30 && f944.palmRScr[1] <= 42 && f944.headScr[1] >= 38 && f944.headScr[1] <= 48 && f944.chestBackDeg >= 8 },
        C3: { earlyMinM: +c3EarlyMin.toFixed(3), earlyMaxM: +c3EarlyMax.toFixed(3), at1152M: +c3At1152.toFixed(3), at1184M: +c3At1184.toFixed(3), elbowsBelowWrists: c3ElbowsBelow, pass: c3EarlyMin >= 0.20 && c3EarlyMax <= 0.30 && c3At1152 >= 0.31 && c3At1152 <= 0.42 && c3At1184 >= 0.31 && c3At1184 <= 0.42 && c3ElbowsBelow },
        C4: { minHeadBelowPalmsPts: +c4MinMargin.toFixed(1), pass: c4MinMargin >= 7 },
        H1: { uprightSec: +h1UprightSec.toFixed(3), worstBackStepDeg: +h1WorstBackStep.toFixed(2), pass: h1UprightSec <= 0.11 && h1WorstBackStep <= 0.05 },
        D1: { dragGo: DRAG_GO, kneeStart: KNEE_START, kneeHit: KNEE_HIT, overlapPct: +(((KNEE_START - DRAG_GO) / (KNEE_HIT - DRAG_GO)) * 100).toFixed(1), firstFrameMs: +(m.kneeFirstFrameAt * 1000).toFixed(1), pass: m.kneeFirstFrameAt >= 1.07 },
        D2: { headDownMps: +m.headDownMps.toFixed(2), headTowardMps: +m.headTowardMps.toFixed(2), kneeUpMps: +m.kneeUpMps.toFixed(2), kneeForwardMps: +m.kneeForwardMps.toFixed(2), closingMps: +m.closingMps.toFixed(2), pass: m.headDownMps >= 2.8 && m.headTowardMps >= 1.5 && m.kneeUpMps >= 3.2 && m.kneeForwardMps >= 1.0 && m.closingMps >= 7 },
        D3: { headFallsEvery: d3HeadFalls, gapShrinksEvery: d3GapShrinks, gapsM: d3Gaps.map(v => +v.toFixed(2)), pass: d3HeadFalls && d3GapShrinks },
        D4: { visibleFrames: d4Frames.length, higherEach: d4HigherEach, acrossOk: d4AcrossOk, clear: d4Clear, pts: d4Frames.map(fr => fr.kneePadScr.map(v => +v.toFixed(1))), pass: d4Frames.length >= 3 && d4HigherEach && d4AcrossOk && d4Clear },
        D5: { at960: +f960.headScr[1].toFixed(1), preKnee: +fPreKnee.headScr[1].toFixed(1), atKill: +m.headAtKnee[1].toFixed(1), maxUpPts: +d5MaxUp.toFixed(2), last3Down: d5Last3Down, tail: d5Tail.map(v => +v.toFixed(1)), pass: f960.headScr[1] >= 40 && f960.headScr[1] <= 49 && fPreKnee.headScr[1] >= 56 && m.headAtKnee[1] >= 62 && m.headAtKnee[1] <= 76 && d5MaxUp <= 2 && d5Last3Down },
        D6: { first64Deg: +d6First64.toFixed(1), last64Deg: +d6Last64.toFixed(1), pass: d6First64 >= 9 && d6Last64 >= 22 },
        D7: { headDropM: +d7HeadDrop.toFixed(3), chestTurnDeg: +d7ChestTurn.toFixed(1), playerBackM: +d7PlayerBack.toFixed(3), fastestBackMps: +d7FastestBack.toFixed(2), pass: d7HeadDrop >= 0.28 && d7ChestTurn >= 65 && d7PlayerBack >= 0.45 && d7FastestBack >= 3.5 },
        K1: { holdMinDeg: +k1Min.toFixed(2), holdMaxDeg: +k1Max.toFixed(2), spreadDeg: +k1Spread.toFixed(2), at1184Deg: +k1At1184.toFixed(2), maxBefore1700Deg: +k1MaxBefore1700.toFixed(2), pass: k1Min >= 14.5 && k1Max <= 18.5 && k1Spread < 0.5 && k1At1184 >= 28 && k1At1184 <= 32 && k1MaxBefore1700 <= 32 },
        K2: { contactAt: m.contactAt.map(v => +v.toFixed(1)), headAtKneeDown: +m.headAtKnee[1].toFixed(1), pass: m.contactAt[0] >= 43 && m.contactAt[0] <= 54 && m.contactAt[1] >= 68 && m.contactAt[1] <= 80 && m.headAtKnee[1] >= 62 && m.headAtKnee[1] <= 74 },
        K3: { errCm: +m.kneeContactErrCm.toFixed(2), pass: m.kneeContactErrCm <= 2.0 },
        K4: { contactHeightM: +m.kneeContactHeightM.toFixed(3), maxHeightM: +m.kneeMaxHeightM.toFixed(3), maxUpDropMps: +m.kneeMaxUpDropMps.toFixed(2), pass: m.kneeContactHeightM <= 1.30 && m.kneeMaxHeightM <= 1.34 && m.kneeMaxUpDropMps <= 0.6 },
        K5: { frames: k5Frames.length, acrossRange: [+k5AcrossMin.toFixed(1), +k5AcrossMax.toFixed(1)], downRange: [+k5DownMin.toFixed(1), +k5DownMax.toFixed(1)], pts: k5Frames.map(fr => [+(fr.t * 1000).toFixed(0), +fr.kneePadScr[0].toFixed(1), +fr.kneePadScr[1].toFixed(1)]), pass: k5Frames.length >= 6 && k5AcrossMin >= 43 && k5AcrossMax <= 53 && k5DownMin >= 60 && k5DownMax <= 114 },
        K6: { eyeDropM: +k6Drop.toFixed(3), eyeRiseM: +k6Rise.toFixed(3), playerMoveM: +k6Move.toFixed(3), pass: k6Drop >= 0.038 && k6Rise >= 0.06 && k6Move < 0.03 },
        P1: { palmMoveCm: +p1PalmMoveCm.toFixed(2), handTurnDeg: +p1TurnDeg.toFixed(2), highestPalmAfter1250: +p1HighestPalm.toFixed(1), above95After1280: p1Above95After1280, pass: p1PalmMoveCm <= 3 && p1TurnDeg <= 15 && p1HighestPalm > 60 && p1Above95After1280 === 0 },
        P2: { peakAtMs: +(p2Peak.t * 1000).toFixed(0), stumpScr: p2Peak.stumpScr.map(v => +v.toFixed(1)), lookDownDeg: +p2LookDown.toFixed(1), pass: p2Peak.stumpScr[0] >= 44 && p2Peak.stumpScr[0] <= 58 && p2Peak.stumpScr[1] >= 43 && p2Peak.stumpScr[1] <= 57 && p2LookDown >= 0 && p2LookDown <= 6 },
        P3: { slowMaxS: +p3SlowMax.toFixed(3), maxPitchDeg: +p3MaxPitchDeg.toFixed(2), pass: p3SlowMax <= 0.05 && p3MaxPitchDeg <= 0.3 },
        P4: { wristDiffM: +p4WristDiff.toFixed(3), hipsUpMps: +p4HipsUpMps.toFixed(2), feetOffFloorM: +p4FeetOffFloor.toFixed(3), pass: p4WristDiff >= 0.12 && p4HipsUpMps >= 0.8 && p4HipsUpMps <= 2.2 && p4FeetOffFloor >= 0.12 },
        P5: { plateBursts: p5Bursts, pass: p5Bursts === 0 },
        F1: { handedOver: m.handedOver, maxSpeedJumpMps: +f1Jump.toFixed(3), jumpBone: f1JumpBone, pass: m.handedOver && f1Jump <= 0.6 },
        F2: { chestUp2000: +f2000.chestUp.toFixed(2), chestUpEnd: +fEnd.chestUp.toFixed(2), stumpBeyondM: +m.settledHeadAwayM.toFixed(2), thrownM: +m.thrownM.toFixed(2), pass: f2000.chestUp >= 0.9 && fEnd.chestUp >= 0.9 && m.settledHeadAwayM >= 0.4 && m.thrownM >= 0.5 && m.thrownM <= 1.1 },
        S1: { seizeAtMs: +(m.seizeAt * 1000).toFixed(0), wrist2000M: +s1HigherWrist.toFixed(2), knee2000M: +s1HigherKnee.toFixed(2), minChestUp: +chestUpMin.toFixed(2), pass: m.seizeAt >= 1.65 && m.seizeAt <= 1.85 && s1HigherWrist >= 0.22 && s1HigherKnee >= 0.29 && chestUpMin >= 0.7 },
        S2: { chestScr2000: f2000.chestScr.map(v => +v.toFixed(1)), lookDown2000Deg: +(-f2000.pitchDeg).toFixed(1), pass: f2000.chestScr[0] >= 42 && f2000.chestScr[0] <= 62 && f2000.chestScr[1] >= 58 && f2000.chestScr[1] <= 78 && -f2000.pitchDeg >= 24 && -f2000.pitchDeg <= 31 },
        W: { minAnkleMaxM: +wMinAnkleMax.toFixed(3), maxAnkleM: +wMaxAnkle.toFixed(3), hipsMinM: +wHipsMin.toFixed(3), hipsMaxM: +wHipsMax.toFixed(3), dragBothAnklesMaxM: +wDragBothAnklesMax.toFixed(3), popHipsRiseEvery: wPopHipsRiseEvery, pass: wMinAnkleMax <= 0.09 && wMaxAnkle <= 0.20 && wHipsMin >= 0.72 && wHipsMax <= 1.00 && wDragBothAnklesMax <= 0.09 && wPopHipsRiseEvery },
        CAM: { w1: +camR1.toFixed(1), w2: +camR2.toFixed(1), w3: +camR3.toFixed(1), w4: +camR4.toFixed(1), w5: +camR5.toFixed(1), w6: +camR6.toFixed(1), pass: camR1 <= 130 && camR2 <= 36 && camR3 <= 250 && camR4 <= 223 && camR5 <= 280 && camR6 <= 90 },
        E: { camNearestM: +eCamNearest.toFixed(3), wristLDeg: +eWristL.toFixed(1), wristRDeg: +eWristR.toFixed(1), pass: eCamNearest >= 0.30 && eWristL <= 80 && eWristR <= 80 },
      };

      if (TRACE) {
        const boneSeries = frames.filter(fr => fr.t <= THROWN + 0.004 && fr.alive).map(fr => ({
          t: +fr.t.toFixed(4),
          head: [fr.head.x, fr.head.y, fr.head.z],
          chest: [fr.chest.x, fr.chest.y, fr.chest.z],
          hips: [fr.hips.x, fr.hips.y, fr.hips.z],
          handL: [fr.handL.x, fr.handL.y, fr.handL.z],
          handR: [fr.handR.x, fr.handR.y, fr.handR.z],
          footL: [fr.footL.x, fr.footL.y, fr.footL.z],
          footR: [fr.footR.x, fr.footR.y, fr.footR.z],
        }));
        writeFileSync(resolve(TRACE, `bones-${mode}.json`), `${JSON.stringify(boneSeries)}\n`);
        writeFileSync(resolve(TRACE, `trace-${mode}.txt`), `${trace.join('\n')}\n${JSON.stringify(m, null, 1)}\n`);
        writeFileSync(resolve(TRACE, `checks-${mode}.json`), `${JSON.stringify(summary, null, 2)}\n`);
      }

      // ---- Preserved punch, collar, gore, audio, blood, leg-in-frame assertions ----
      expect(m.punchTravelM, `${mode} punchTravelM`).toBeGreaterThanOrEqual(0.50);
      expect(m.punchArmTravelM, `${mode} punchArmTravelM`).toBeGreaterThanOrEqual(0.4);
      expect(m.punchLineDevDeg, `${mode} punchLineDevDeg`).toBeLessThanOrEqual(14);
      expect(m.punchEndSpeed, `${mode} punch accelerates`).toBeGreaterThan(m.punchStartSpeed);
      expect(m.punchWristRollRatio, `${mode} punchWristRollRatio`).toBeLessThanOrEqual(0.30);
      expect(m.punchContactErrCm, `${mode} punchContactErrCm`).toBeLessThanOrEqual(3.0);
      expect(m.kneeTravelM, `${mode} kneeTravelM`).toBeGreaterThanOrEqual(0.40);
      expect(m.kneeLegTravelM, `${mode} kneeLegTravelM`).toBeGreaterThanOrEqual(0.36);

      const frameTol = dt + 0.004;
      for (const [soundId, cueT] of REQUIRED_SOUNDS) {
        const match = h.soundEvents.find(e => e.id === soundId && Math.abs(e.t - cueT) <= frameTol);
        expect(match, `${mode} sound ${soundId} within 1 frame of ${cueT}s`).toBeTruthy();
      }
      expect(m.surfaceBloodTotalFrames, `${mode} surfaceBloodTotalFrames`).toBeGreaterThan(60);
      expect(m.surfaceBloodActiveFrames, `${mode} surfaceBloodActiveFrames`).toBe(m.surfaceBloodTotalFrames);
      expect(m.dentSwapped).toBe(true);
      expect(h.bloodPunch).toHaveBeenCalledOnce();
      expect(h.bloodPunch).toHaveBeenCalledWith(expect.any(THREE.Vector3), expect.any(THREE.Vector3), true);
      expect(m.eyeGibsAfterPunch).toBeGreaterThanOrEqual(1);
      expect(m.danglingEyeAttachedAfterPunch).toBe(true);
      expect(m.eyeSwingDeg, `${mode} eyeSwingDeg`).toBeGreaterThanOrEqual(20);
      expect(m.collarHeldUntil, `${mode} collar held until`).toBeGreaterThan(HOLD_WIND);
      expect(m.collarHeldUntil, `${mode} collar let go at or before punch`).toBeLessThanOrEqual(PUNCH);
      expect(m.collarGapAtPunchCm, `${mode} collar gap at punch`).toBeGreaterThanOrEqual(4);
      expect(m.kneeStumpMounted).toBe(true);

      // ---- Section 11.1: J1-J5, R1-R4, N1 ----
      expect(j1Rise, `${mode} J1 hip rise`).toBeGreaterThanOrEqual(0.05);
      expect(j2Snap, `${mode} J2 back snap`).toBeGreaterThanOrEqual(22);
      expect(j3MinApart, `${mode} J3 wrists apart`).toBeGreaterThanOrEqual(0.9);
      expect(j3DiffCount, `${mode} J3 wrists height diff frames`).toBeGreaterThanOrEqual(8);
      expect(j3RightAboveElbow, `${mode} J3 right wrist above elbow`).toBeGreaterThanOrEqual(0.15);
      expect(j3WristsAboveHips, `${mode} J3 both wrists >= 0.30 m above hips`).toBe(true);
      expect(j4EngineStill, `${mode} J4 victimStill`).toBeLessThan(0.15);
      expect(j4BoneStill, `${mode} J4 worst bone still`).toBeLessThanOrEqual(0.15);
      expect(j5MinPalmHead, `${mode} J5 palms away from head 500-700`).toBeGreaterThanOrEqual(0.30);
      expect(j5PlayerStep, `${mode} J5 player step 440-600`).toBeLessThan(0.03);
      expect(r1RootTravel, `${mode} R1 root travel away`).toBeGreaterThanOrEqual(0.24);
      expect(r1LeftLiftMax, `${mode} R1 left ankle lift`).toBeGreaterThan(0.09);
      expect(r1RightLiftMax, `${mode} R1 right ankle lift`).toBeGreaterThan(0.09);
      expect(r1FootLTravel, `${mode} R1 left foot travel`).toBeGreaterThanOrEqual(0.25);
      expect(r1FootRTravel, `${mode} R1 right foot travel`).toBeGreaterThanOrEqual(0.24);
      expect(r2MaxDist, `${mode} R2 eye-head dist 540-700`).toBeGreaterThanOrEqual(0.95);
      expect(r3ChestBack, `${mode} R3 chest back at 800`).toBeGreaterThanOrEqual(20);
      expect(f656.headScr[1], `${mode} R4 head down 656`).toBeGreaterThanOrEqual(38);
      expect(f656.headScr[1], `${mode} R4 head down 656`).toBeLessThanOrEqual(50);
      expect(f656.chestScr[1], `${mode} R4 chest down 656`).toBeGreaterThanOrEqual(60);
      expect(f656.chestScr[1], `${mode} R4 chest down 656`).toBeLessThanOrEqual(76);
      if (surrendered) {
        expect(n1Rise190, `kneel N1 hips rise 150-190`).toBeLessThanOrEqual(0.10);
        expect(n1Rise350, `kneel N1 hips rise 150-350`).toBeGreaterThanOrEqual(0.30);
        expect(n1CollarMaxCm, `kneel N1 left palm to collar 150-400`).toBeLessThanOrEqual(2.0);
      }

      // ---- Section 11.2: C1-C4, H1 ----
      expect(m.clinchFrames, `${mode} C1 clinch frames`).toBeGreaterThanOrEqual(15);
      expect(m.palmOffSkullMaxCm, `${mode} C1 palm off skull`).toBeLessThanOrEqual(3.0);
      expect(m.palmStackMinCm, `${mode} C1 palm stack`).toBeGreaterThanOrEqual(1.0);
      expect(m.forearmSideMinCm, `${mode} C1 forearm side`).toBeGreaterThanOrEqual(3.0);
      expect(m.palmReachMaxM, `${mode} C1 palm reach`).toBeLessThanOrEqual(REACH);
      expect(sleeveSeen, `${mode} C1 sleeve seen (${sleeveSeenAt.toFixed(3)}..${sleeveLastAt.toFixed(3)})`).toBe(0);
      expect(c2PalmApart, `${mode} C2 palms apart at 944`).toBeLessThanOrEqual(4);
      expect(f944.palmLScr[0], `${mode} C2 palmL across`).toBeGreaterThanOrEqual(39);
      expect(f944.palmLScr[0], `${mode} C2 palmL across`).toBeLessThanOrEqual(49);
      expect(f944.palmRScr[0], `${mode} C2 palmR across`).toBeGreaterThanOrEqual(39);
      expect(f944.palmRScr[0], `${mode} C2 palmR across`).toBeLessThanOrEqual(49);
      expect(f944.palmLScr[1], `${mode} C2 palmL down`).toBeGreaterThanOrEqual(30);
      expect(f944.palmLScr[1], `${mode} C2 palmL down`).toBeLessThanOrEqual(42);
      expect(f944.palmRScr[1], `${mode} C2 palmR down`).toBeGreaterThanOrEqual(30);
      expect(f944.palmRScr[1], `${mode} C2 palmR down`).toBeLessThanOrEqual(42);
      expect(f944.headScr[1], `${mode} C2 head down`).toBeGreaterThanOrEqual(38);
      expect(f944.headScr[1], `${mode} C2 head down`).toBeLessThanOrEqual(48);
      expect(f944.chestBackDeg, `${mode} C2 chest back`).toBeGreaterThanOrEqual(8);
      expect(c3EarlyMin, `${mode} C3 elbows apart 880-1056 min`).toBeGreaterThanOrEqual(0.20);
      expect(c3EarlyMax, `${mode} C3 elbows apart 880-1056 max`).toBeLessThanOrEqual(0.30);
      expect(c3At1152, `${mode} C3 elbows apart 1152`).toBeGreaterThanOrEqual(0.31);
      expect(c3At1152, `${mode} C3 elbows apart 1152`).toBeLessThanOrEqual(0.42);
      expect(c3At1184, `${mode} C3 elbows apart 1184`).toBeGreaterThanOrEqual(0.31);
      expect(c3At1184, `${mode} C3 elbows apart 1184`).toBeLessThanOrEqual(0.42);
      expect(c3ElbowsBelow, `${mode} C3 elbows below wrists`).toBe(true);
      expect(c4MinMargin, `${mode} C4 head below palms 1120-1184`).toBeGreaterThanOrEqual(7);
      expect(h1UprightSec, `${mode} H1 upright seconds`).toBeLessThanOrEqual(0.11);
      expect(h1WorstBackStep, `${mode} H1 chest going forward every frame`).toBeLessThanOrEqual(0.5);

      // ---- Section 11.3: D1-D7, K1-K6 ----
      expect(m.kneeFirstFrameAt, `${mode} D1 knee first frame`).toBeGreaterThanOrEqual(KNEE_START);
      expect(m.headDownMps, `${mode} D2 head down`).toBeGreaterThanOrEqual(2.8);
      expect(m.headTowardMps, `${mode} D2 head toward`).toBeGreaterThanOrEqual(1.5);
      expect(m.kneeUpMps, `${mode} D2 knee up`).toBeGreaterThanOrEqual(3.2);
      expect(m.kneeForwardMps, `${mode} D2 knee forward`).toBeGreaterThanOrEqual(1.0);
      expect(m.closingMps, `${mode} D2 closing speed`).toBeGreaterThanOrEqual(7);
      expect(d3HeadFalls, `${mode} D3 head falls every frame 1056-knee`).toBe(true);
      expect(d3GapShrinks, `${mode} D3 face-knee gap shrinks every frame (${d3Gaps.map(v => v.toFixed(2)).join(',')})`).toBe(true);
      expect(d4Frames.length, `${mode} D4 knee visible pre-contact frames`).toBeGreaterThanOrEqual(3);
      expect(d4HigherEach, `${mode} D4 knee higher each frame`).toBe(true);
      expect(d4AcrossOk, `${mode} D4 knee across 44..56`).toBe(true);
      expect(d4Clear, `${mode} D4 no body part between eye and knee`).toBe(true);
      expect(f960.headScr[1], `${mode} D5 head down 960`).toBeGreaterThanOrEqual(40);
      expect(f960.headScr[1], `${mode} D5 head down 960`).toBeLessThanOrEqual(49);
      expect(fPreKnee.headScr[1], `${mode} D5 head down pre-knee`).toBeGreaterThanOrEqual(56);
      expect(m.headAtKnee[1], `${mode} D5 head down at kill`).toBeGreaterThanOrEqual(62);
      expect(m.headAtKnee[1], `${mode} D5 head down at kill`).toBeLessThanOrEqual(76);
      expect(d5MaxUp, `${mode} D5 head max up step`).toBeLessThanOrEqual(2);
      expect(d5Last3Down, `${mode} D5 head down on last 3 frames`).toBe(true);
      expect(d6First64, `${mode} D6 chest turn 960-1024`).toBeGreaterThanOrEqual(9);
      expect(d6Last64, `${mode} D6 chest turn 1136-1200`).toBeGreaterThanOrEqual(22);
      expect(d7HeadDrop, `${mode} D7 head drop 960-kill`).toBeGreaterThanOrEqual(0.28);
      expect(d7ChestTurn, `${mode} D7 chest turn 960-kill`).toBeGreaterThanOrEqual(65);
      expect(d7PlayerBack, `${mode} D7 player back 960-1152`).toBeGreaterThanOrEqual(0.45);
      expect(d7FastestBack, `${mode} D7 player fastest back`).toBeGreaterThanOrEqual(3.5);
      expect(k1Min, `${mode} K1 hold min`).toBeGreaterThanOrEqual(14.5);
      expect(k1Max, `${mode} K1 hold max`).toBeLessThanOrEqual(18.5);
      expect(k1Spread, `${mode} K1 hold spread`).toBeLessThan(0.5);
      expect(k1At1184, `${mode} K1 at 1184`).toBeGreaterThanOrEqual(28);
      expect(k1At1184, `${mode} K1 at 1184`).toBeLessThanOrEqual(32);
      expect(k1MaxBefore1700, `${mode} K1 max before 1700`).toBeLessThanOrEqual(32);
      expect(m.contactAt[0], `${mode} K2 contact across`).toBeGreaterThanOrEqual(43);
      expect(m.contactAt[0], `${mode} K2 contact across`).toBeLessThanOrEqual(54);
      expect(m.contactAt[1], `${mode} K2 contact down`).toBeGreaterThanOrEqual(68);
      expect(m.contactAt[1], `${mode} K2 contact down`).toBeLessThanOrEqual(80);
      expect(m.headAtKnee[1], `${mode} K2 head down at kill`).toBeGreaterThanOrEqual(62);
      expect(m.headAtKnee[1], `${mode} K2 head down at kill`).toBeLessThanOrEqual(74);
      expect(m.kneeContactErrCm, `${mode} K3 knee contact error`).toBeLessThanOrEqual(2.0);
      expect(m.kneeContactHeightM, `${mode} K4 knee height at contact`).toBeLessThanOrEqual(1.30);
      expect(m.kneeMaxHeightM, `${mode} K4 knee max height`).toBeLessThanOrEqual(1.34);
      expect(m.kneeMaxUpDropMps, `${mode} K4 knee max up speed drop`).toBeLessThanOrEqual(0.6);
      expect(k5Frames.length, `${mode} K5 knee after contact frames`).toBeGreaterThanOrEqual(6);
      expect(k5AcrossMin, `${mode} K5 knee across min`).toBeGreaterThanOrEqual(43);
      expect(k5AcrossMax, `${mode} K5 knee across max`).toBeLessThanOrEqual(53);
      expect(k5DownMin, `${mode} K5 knee down min`).toBeGreaterThanOrEqual(60);
      expect(k5DownMax, `${mode} K5 knee down max`).toBeLessThanOrEqual(114);
      expect(k6Drop, `${mode} K6 eye drop 880-960`).toBeGreaterThanOrEqual(0.038);
      expect(k6Rise, `${mode} K6 eye rise 1088-1200`).toBeGreaterThanOrEqual(0.06);
      expect(k6Move, `${mode} K6 player move 1152-1200`).toBeLessThan(0.03);

      // ---- Section 11.4: P1-P5, F1-F2, S1-S2 ----
      expect(p1PalmMoveCm, `${mode} P1 palm move at knee`).toBeLessThanOrEqual(3);
      expect(p1TurnDeg, `${mode} P1 hand turn at knee`).toBeLessThanOrEqual(15);
      expect(p1HighestPalm, `${mode} P1 highest palm after 1250`).toBeGreaterThan(60);
      expect(p1Above95After1280, `${mode} P1 palms above 95% after 1280`).toBe(0);
      expect(p2Peak.stumpScr[0], `${mode} P2 stump across`).toBeGreaterThanOrEqual(44);
      expect(p2Peak.stumpScr[0], `${mode} P2 stump across`).toBeLessThanOrEqual(58);
      expect(p2Peak.stumpScr[1], `${mode} P2 stump down`).toBeGreaterThanOrEqual(43);
      expect(p2Peak.stumpScr[1], `${mode} P2 stump down`).toBeLessThanOrEqual(57);
      expect(p2LookDown, `${mode} P2 look below level at peak`).toBeGreaterThanOrEqual(0);
      expect(p2LookDown, `${mode} P2 look below level at peak`).toBeLessThanOrEqual(6);
      expect(p3SlowMax, `${mode} P3 hips slow streak`).toBeLessThanOrEqual(0.05);
      expect(p3MaxPitchDeg, `${mode} P3 look never above level`).toBeLessThanOrEqual(0.3);
      expect(p4WristDiff, `${mode} P4 wrists uneven at 1300`).toBeGreaterThanOrEqual(0.12);
      expect(p4HipsUpMps, `${mode} P4 hips speed up at 1300`).toBeGreaterThanOrEqual(0.8);
      expect(p4HipsUpMps, `${mode} P4 hips speed up at 1300`).toBeLessThanOrEqual(2.2);
      expect(p4FeetOffFloor, `${mode} P4 feet off floor at 1300`).toBeGreaterThanOrEqual(0.12);
      expect(p5Bursts, `${mode} P5 plate bursts 1200-2400`).toBe(0);
      expect(m.handedOver, `${mode} F1 handed over`).toBe(true);
      expect(dead, `${mode} F1 handoff frame`).toBeGreaterThanOrEqual(3);
      expect(f1Jump, `${mode} F1 speed jump at switch (bone ${f1JumpBone})`).toBeLessThanOrEqual(0.6);
      expect(f2000.chestUp, `${mode} F2 chest up at 2000`).toBeGreaterThanOrEqual(0.9);
      expect(fEnd.chestUp, `${mode} F2 chest up at end`).toBeGreaterThanOrEqual(0.9);
      expect(m.settledHeadAwayM, `${mode} F2 stump beyond hips`).toBeGreaterThanOrEqual(0.4);
      expect(m.thrownM, `${mode} F2 thrown distance`).toBeGreaterThanOrEqual(0.5);
      expect(m.thrownM, `${mode} F2 thrown distance`).toBeLessThanOrEqual(1.1);
      expect(m.seizeAt, `${mode} S1 seize start`).toBeGreaterThanOrEqual(1.65);
      expect(m.seizeAt, `${mode} S1 seize start`).toBeLessThanOrEqual(1.85);
      expect(s1HigherWrist, `${mode} S1 higher wrist at 2000`).toBeGreaterThanOrEqual(0.22);
      expect(s1HigherKnee, `${mode} S1 higher knee at 2000`).toBeGreaterThanOrEqual(0.29);
      expect(chestUpMin, `${mode} S1 chest up min`).toBeGreaterThanOrEqual(0.7);
      expect(phases, `${mode} seizure phases`).toEqual(expect.arrayContaining(['tonic', 'clonic']));
      expect(handMoved, `${mode} seizure clonic travel`).toBeGreaterThanOrEqual(0.3);
      expect(f2000.chestScr[0], `${mode} S2 chest across 2000`).toBeGreaterThanOrEqual(42);
      expect(f2000.chestScr[0], `${mode} S2 chest across 2000`).toBeLessThanOrEqual(62);
      expect(f2000.chestScr[1], `${mode} S2 chest down 2000`).toBeGreaterThanOrEqual(58);
      expect(f2000.chestScr[1], `${mode} S2 chest down 2000`).toBeLessThanOrEqual(78);
      expect(-f2000.pitchDeg, `${mode} S2 look down 2000`).toBeGreaterThanOrEqual(24);
      expect(-f2000.pitchDeg, `${mode} S2 look down 2000`).toBeLessThanOrEqual(31);

      // ---- Section 11.5: W, CAM, E + leg & scene invariants ----
      expect(wMinAnkleMax, `${mode} W at least one ankle <= 0.09 m`).toBeLessThanOrEqual(0.09);
      expect(wMaxAnkle, `${mode} W no ankle > 0.20 m`).toBeLessThanOrEqual(0.20);
      expect(wHipsMin, `${mode} W hips >= 0.72 m`).toBeGreaterThanOrEqual(0.72);
      expect(wHipsMax, `${mode} W hips <= 1.00 m`).toBeLessThanOrEqual(1.00);
      expect(wDragBothAnklesMax, `${mode} W drag both ankles <= 0.09 m`).toBeLessThanOrEqual(0.09);
      expect(wPopHipsRiseEvery, `${mode} W pop-up hips rise every frame`).toBe(true);
      expect(camR1, `${mode} CAM 500-820`).toBeLessThanOrEqual(130);
      expect(camR2, `${mode} CAM 820-1088`).toBeLessThanOrEqual(36);
      expect(camR3, `${mode} CAM 1088-1190`).toBeLessThanOrEqual(250);
      expect(camR4, `${mode} CAM 1190-1270`).toBeLessThanOrEqual(223);
      expect(camR5, `${mode} CAM 1270-1700`).toBeLessThanOrEqual(280);
      expect(camR6, `${mode} CAM 1700-2400`).toBeLessThanOrEqual(90);
      expect(eCamNearest, `${mode} E camNearest`).toBeGreaterThanOrEqual(0.30);
      expect(eWristL, `${mode} E wristL`).toBeLessThanOrEqual(80);
      expect(eWristR, `${mode} E wristR`).toBeLessThanOrEqual(80);

      expect(legFrames, `${mode} leg frames`).toBeGreaterThanOrEqual(12);
      expect(hipHighest, `${mode} hip below bottom edge`).toBeLessThanOrEqual(-1.02);
      expect(thighNearest, `${mode} thigh nearest eye`).toBeGreaterThanOrEqual(0.3);

      expect(kills.length).toBe(1);
      expect(kills[0]!.k.damage.source).toBe('execute_faceDent');
      expect(Math.abs(kills[0]!.t - THROWN)).toBeLessThanOrEqual(frameTol);
      expect(h.shakes).toEqual([]);
      expect(h.kicks.length).toBe(2);
      expect(Math.abs(h.kicks[0]! - PUNCH)).toBeLessThanOrEqual(frameTol);
      expect(Math.abs(h.kicks[1]! - KNEE_HIT)).toBeLessThanOrEqual(frameTol);
      expect(Math.min(...h.scales), `${mode} clock scale`).toBe(1);
      expect(h.takeDamage).not.toHaveBeenCalled();
      expect(ends.length).toBe(1);
      expect(Math.abs(ends[0]! - LENGTH)).toBeLessThanOrEqual(frameTol);
      expect(h.player.parked).toBe(false);
      expect(h.legs.root.visible).toBe(false);

      h.gore.clear();
    });
  }

  it('four more of each, each with its own random draws (F2, S1): on his back every time, feet toward the player, seizing there and never turned off his back', async () => {
    const runs: { name: string; handed: boolean; seizeAt: number; chestUp2000: number; chestUpEnd: number; chestUpMin: number; headBeyond: number; thrownM: number; wrist2000: number; knee2000: number }[] = [];
    for (const surrendered of [false, true]) {
      for (let run = 0; run < 4; run++) {
        const h = buildHarness({ surrendered, world: await freshWorld() });
        for (let i = 0; i < 7 + run * 13 + (surrendered ? 5 : 0); i++) Math.random();
        expect(h.start()).toBe(true);
        const startElapsed = h.ctx.time.elapsed;
        const bones = h.s.e.char.bones;
        const floorY = h.s.e.char.root.position.y;
        const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(bones[b]!.matrixWorld);
        let chestUpMin = Infinity;
        let chestUp2000 = NaN, wrist2000 = NaN, knee2000 = NaN;
        const frames = Math.ceil((LENGTH + 3.2) * 60);
        for (let f = 0; f < frames; f++) {
          h.step();
          const t = h.ctx.time.elapsed - startElapsed;
          if (Math.abs(t - 2.0) <= 1 / 120) {
            chestUp2000 = new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y;
            wrist2000 = Math.max(at(HB.handL).y, at(HB.handR).y) - floorY;
            knee2000 = Math.max(at(HB.shinL).y, at(HB.shinR).y) - floorY;
          }
          if (faceDentMetrics.seizeAt >= 0 && t > faceDentMetrics.seizeAt) {
            chestUpMin = Math.min(chestUpMin, new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y);
          }
        }
        runs.push({
          name: `${surrendered ? 'kneel' : 'stand'} run ${run}`,
          handed: faceDentMetrics.handedOver,
          seizeAt: faceDentMetrics.seizeAt,
          chestUp2000,
          chestUpEnd: faceDentMetrics.settledChestUp,
          chestUpMin,
          headBeyond: faceDentMetrics.settledHeadAwayM,
          thrownM: faceDentMetrics.thrownM,
          wrist2000,
          knee2000,
        });
        h.gore.clear();
      }
    }
    if (TRACE) {
      writeFileSync(resolve(TRACE, 'trace-runs.txt'), `${runs.map(r => `${r.name}: seizeAt ${r.seizeAt.toFixed(2)} chestUp2000 ${r.chestUp2000.toFixed(2)} end ${r.chestUpEnd.toFixed(2)} min ${r.chestUpMin.toFixed(2)} headBeyond ${r.headBeyond.toFixed(2)} thrown ${r.thrownM.toFixed(2)} wrist ${r.wrist2000.toFixed(2)} knee ${r.knee2000.toFixed(2)}`).join('\n')}\n`);
    }
    for (const r of runs) {
      expect(r.handed, `${r.name} handed over`).toBe(true);
      expect(r.seizeAt, `${r.name} S1 seizeAt`).toBeGreaterThanOrEqual(1.65);
      expect(r.seizeAt, `${r.name} S1 seizeAt`).toBeLessThanOrEqual(1.85);
      expect(r.chestUp2000, `${r.name} F2 chest up at 2000`).toBeGreaterThanOrEqual(0.9);
      expect(r.chestUpEnd, `${r.name} F2 chest up at end`).toBeGreaterThanOrEqual(0.9);
      expect(r.chestUpMin, `${r.name} S1 chest up min`).toBeGreaterThanOrEqual(0.7);
      expect(r.headBeyond, `${r.name} F2 stump beyond hips`).toBeGreaterThanOrEqual(0.4);
      expect(r.thrownM, `${r.name} F2 thrown distance`).toBeGreaterThanOrEqual(0.5);
      expect(r.thrownM, `${r.name} F2 thrown distance`).toBeLessThanOrEqual(1.1);
      expect(r.wrist2000, `${r.name} S1 higher wrist at 2000`).toBeGreaterThanOrEqual(0.22);
      expect(r.knee2000, `${r.name} S1 higher knee at 2000`).toBeGreaterThanOrEqual(0.29);
    }
  });

  it('victim stays smooth without jitter while on his feet (0 to hand-off), standing and kneeling', async () => {
    const tracked = [
      ['head', HB.head],
      ['chest', HB.chest],
      ['hips', HB.hips],
      ['handL', HB.handL],
      ['handR', HB.handR],
      ['footL', HB.footL],
      ['footR', HB.footR],
    ] as const;
    type BoneName = (typeof tracked)[number][0];
    const sg5 = [-3 / 35, 12 / 35, 17 / 35, 12 / 35, -3 / 35];
    const isBlow = (t: number) => Math.abs(t - PUNCH) <= 0.025 || Math.abs(t - KNEE_HIT) <= 0.025;

    for (const surrendered of [false, true]) {
      const mode = surrendered ? 'kneel' : 'stand';
      const h = buildHarness({ surrendered, world: await freshWorld() });
      expect(h.start()).toBe(true);
      const startElapsed = h.ctx.time.elapsed;
      const bones = h.s.e.char.bones;
      const rows: ({ t: number } & Record<BoneName, [number, number, number]>)[] = [];
      const total = Math.ceil((THROWN + 0.05) * 60);
      const p = new THREE.Vector3();
      for (let f = 0; f < total; f++) {
        h.step();
        const t = h.ctx.time.elapsed - startElapsed;
        if (t > THROWN + 0.004 || !h.s.e.alive) break;
        const row = { t } as { t: number } & Record<BoneName, [number, number, number]>;
        for (const [name, id] of tracked) {
          p.setFromMatrixPosition(bones[id]!.matrixWorld);
          row[name] = [p.x, p.y, p.z];
        }
        rows.push(row);
      }
      expect(rows.length, `${mode} sampled alive frames`).toBeGreaterThanOrEqual(75);

      const flips02 = {} as Record<BoneName, number>;
      const dragFlips02 = {} as Record<BoneName, number>;
      const sg5RmsCm = {} as Record<BoneName, number>;
      let totalFlips02 = 0;
      let flipSumCm = 0;

      for (const [name] of tracked) {
        const pts = rows.map(r => r[name]);
        const d2: [number, number, number][] = [];
        for (let i = 1; i < pts.length - 1; i++) {
          d2[i] = [
            (pts[i + 1]![0] - 2 * pts[i]![0] + pts[i - 1]![0]) * 100,
            (pts[i + 1]![1] - 2 * pts[i]![1] + pts[i - 1]![1]) * 100,
            (pts[i + 1]![2] - 2 * pts[i]![2] + pts[i - 1]![2]) * 100,
          ];
        }
        let fc = 0;
        let dfc = 0;
        let sgSq = 0;
        let sgN = 0;
        for (let i = 2; i < pts.length - 1; i++) {
          const t = rows[i]!.t;
          if (isBlow(t)) continue;
          const cur = d2[i]!;
          const prev = d2[i - 1]!;
          const len = Math.hypot(cur[0], cur[1], cur[2]);
          if (cur[0] * prev[0] + cur[1] * prev[1] + cur[2] * prev[2] < 0 && !isBlow(rows[i - 1]!.t) && len >= 0.2) {
            fc++;
            flipSumCm += len;
            if (t >= DRAG_GO && t < KNEE_HIT) dfc++;
          }
          if (i >= 4 && i < pts.length - 4) {
            let sx = 0, sy = 0, sz = 0;
            for (let k = -2; k <= 2; k++) {
              const w = sg5[k + 2]!;
              const q = pts[i + k]!;
              sx += q[0] * w; sy += q[1] * w; sz += q[2] * w;
            }
            const r = Math.hypot(pts[i]![0] - sx, pts[i]![1] - sy, pts[i]![2] - sz) * 100;
            sgSq += r * r;
            sgN++;
          }
        }
        flips02[name] = fc;
        dragFlips02[name] = dfc;
        sg5RmsCm[name] = Math.sqrt(sgSq / sgN);
        totalFlips02 += fc;
      }

      if (!surrendered) {
        // Standing baseline before fix: 146 flips (>= 0.2 cm), 216.05 cm sum, head 24, footL 26, footR 31, hips sg5 0.24 cm.
        expect(totalFlips02, 'stand total accel flips >= 0.2 cm').toBeLessThanOrEqual(32);
        expect(flipSumCm, 'stand total flip magnitude (cm)').toBeLessThanOrEqual(35);
        expect(flips02.head, 'stand head flips').toBeLessThanOrEqual(6);
        expect(flips02.footL, 'stand footL flips').toBeLessThanOrEqual(4);
        expect(flips02.footR, 'stand footR flips').toBeLessThanOrEqual(2);
        expect(sg5RmsCm.hips, 'stand hips sg5 residual RMS (cm)').toBeLessThanOrEqual(0.12);
      } else {
        // Kneeling baseline before fix: 167 flips (>= 0.2 cm), 240.96 cm sum, head 26, footL 32, footR 34, hips sg5 0.25 cm.
        expect(totalFlips02, 'kneel total accel flips >= 0.2 cm').toBeLessThanOrEqual(58);
        expect(flipSumCm, 'kneel total flip magnitude (cm)').toBeLessThanOrEqual(70);
        expect(flips02.head, 'kneel head flips').toBeLessThanOrEqual(9);
        expect(flips02.footL, 'kneel footL flips').toBeLessThanOrEqual(12);
        expect(flips02.footR, 'kneel footR flips').toBeLessThanOrEqual(7);
        expect(sg5RmsCm.hips, 'kneel hips sg5 residual RMS (cm)').toBeLessThanOrEqual(0.14);
      }
      expect(dragFlips02.footL, `${mode} footL flips during drag`).toBe(0);
      expect(dragFlips02.footR, `${mode} footR flips during drag`).toBe(0);

      h.gore.clear();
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

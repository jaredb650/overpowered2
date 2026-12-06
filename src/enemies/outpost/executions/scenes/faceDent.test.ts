/**
 * Execution `faceDent` ("face dent and knee"): contract, timing, sound cues, and full real-physics + real-GoreSystem
 * + real-HumanoidAnimator + real-Legs frame-by-frame measurements for standing, kneeling, and abort paths.
 */
import { readFileSync } from 'node:fs';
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
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import { Legs } from '../../../../weapons/viewmodels/legs';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, ROOT_STILL, checkScene, levelAt, maxLength, type Cue, type PickFacts } from '../scene';
import boneSpear from './boneSpear';
import faceDent, {
  DRAW, DROP_END, GRAB, GRAB_HEAD, HOLD_WIND, KILL_SPEC, KNEE_GONE, KNEE_HIT, KNEE_PEAK, KNEE_PITCH_FLOOR, KNEE_START, KNEES_HIT,
  LENGTH, LET_GO, PUNCH, PUNCH_STAY, REACH, RELEASE, REST, RETRACT, REVEAL, SETTLED, THROWN, WIND, faceDentMetrics,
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
  ['gore_splat', KNEES_HIT],
  ['skull_fragments', KNEE_HIT],
  ['exec_chop_break', KNEE_HIT],
  ['gib_squelch', KNEE_HIT],
  ['blood_splatter', KNEE_HIT],
  ['stomp_crunch', KNEE_HIT],
];

const TRUNK_BONES = [HB.hips, HB.spine, HB.chest, HB.neck, HB.head] as const;
const STILL_SPEED = 0.12;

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
    // He leaves the knee 0.1 s after it lands (the blow going through him): the handoff to his ragdoll.
    expect(faceDent.ragdollAt).toBe(THROWN);
    expect(THROWN - KNEE_HIT).toBeCloseTo(ROOT_STILL, 9);
    expect(faceDent.drawAt).toBe(DRAW);
    expect(faceDent.tail ?? 0).toBe(0);
    expect(checkScene(faceDent, sounds)).toEqual([]);
  });

  it('has the exact moment-by-moment beat ordering and ROOT_STILL before the knee kill', () => {
    const beats = [REST, GRAB, WIND, HOLD_WIND, PUNCH, PUNCH_STAY, RETRACT, LET_GO, REACH, KNEES_HIT, DROP_END, GRAB_HEAD, KNEE_START, KNEE_HIT, KNEE_PEAK, THROWN, REVEAL, KNEE_GONE, RELEASE, SETTLED, DRAW, LENGTH];
    expect(beats).toEqual([0, 0.15, 0.32, 0.36, 0.44, 0.50, 0.64, 0.74, 0.78, 0.80, 0.82, 1.00, 1.12, 1.28, 1.32, 1.38, 1.48, 1.5, 1.6, 1.94, 2.06, 2.40]);
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    // The haul on his head is the knee's wind-up: at least 0.1 s of it before the knee leaves the floor; and the look
    // holds on the burst and the stump for at least 0.15 s before it goes after him.
    expect(KNEE_START - GRAB_HEAD).toBeGreaterThanOrEqual(0.1);
    expect(REVEAL - KNEE_HIT).toBeGreaterThanOrEqual(0.15);

    const vKeys = faceDent.victim;
    // His root is still for the last ROOT_STILL before the handoff: the last key is at the knee, its root the key before's.
    expect(vKeys[vKeys.length - 1]!.t).toBeCloseTo(THROWN - ROOT_STILL, 9);
    expect(vKeys[vKeys.length - 1]!.pull).toBe(vKeys[vKeys.length - 2]!.pull);
    // Keys before 500 ms do not set drop/kneel so standing stays standing and kneeling stays kneeling.
    for (const k of vKeys) {
      if (k.t < PUNCH_STAY) {
        expect('drop' in k.shape).toBe(false);
        expect('kneel' in k.shape).toBe(false);
      }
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

  it('keys all 10 required catalog sounds, no shake and one kick at each of the two blows, and blunt head KILL_SPEC', () => {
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
    // It looks at the middle of his head for both bodies, trailing it (so his shaking does not shake the picture), and
    // from the grab on his head to the reveal the eye is at his head's height.
    expect(faceDent.framing.stand!.aim).toBe('head');
    expect(faceDent.framing.kneel!.aim).toBe('head');
    expect(faceDent.follow).toBeGreaterThan(0);
    for (const k of faceDent.camera) if (k.t >= GRAB_HEAD && k.t <= REVEAL) expect(k.level, `camera key at ${k.t}`).toBe(1);
    // No key of the camera snaps.
    for (const k of faceDent.camera) expect(k.ease).not.toBe('snap');
    expect(faceDent.kill).toBeNull();
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(KILL_SPEC.slice).toBeUndefined();
  });
});

describe('the camera options the face dent added to the core (opt-in)', () => {
  it('no other scene uses them: every other scene keeps the eye and the look it always had', () => {
    for (const s of SCENES) {
      if (s === faceDent) continue;
      expect(s.follow, `${s.id} follow`).toBeUndefined();
      expect(s.kill?.headBurst, `${s.id} headBurst`).toBeUndefined();
      for (const k of s.camera) expect(k.level, `${s.id} camera key at ${k.t}`).toBeUndefined();
      for (let t = 0; t <= s.length; t += 0.05) expect(levelAt(s, t), `${s.id} level at ${t.toFixed(2)}`).toBe(0);
    }
  });

  it('`level` is 0 before it is keyed, 1 where it is keyed 1, between in between, in both track modes', () => {
    const keys = [{ t: 0, level: 0 }, { t: 1, level: 1 }, { t: 2, level: 1 }, { t: 3 }];
    for (const smooth of [false, true]) {
      const sc = { camera: keys, smooth };
      expect(levelAt(sc, -1)).toBe(0);
      expect(levelAt(sc, 0)).toBe(0);
      expect(levelAt(sc, 0.5)).toBeGreaterThan(0.2);
      expect(levelAt(sc, 0.5)).toBeLessThan(0.8);
      expect(levelAt(sc, 1.5)).toBeCloseTo(1, 6);
      expect(levelAt(sc, 2.5)).toBeGreaterThan(0.2);
      expect(levelAt(sc, 2.5)).toBeLessThan(0.8);
      expect(levelAt(sc, 3)).toBe(0);
    }
  });

  it('the face dent: eye at his head from the grab to the reveal, back to the player\'s own by the end; the kill says the head is burst', () => {
    for (let t = GRAB_HEAD; t <= REVEAL; t += 0.02) expect(levelAt(faceDent, t), `level at ${t.toFixed(2)}`).toBeCloseTo(1, 6);
    expect(levelAt(faceDent, 0.3)).toBe(0);
    expect(levelAt(faceDent, LENGTH)).toBe(0);
    expect(KILL_SPEC.headBurst).toBe(true);
  });
});

describe('faceDent live simulation (real Rapier physics, Character, GoreSystem, and Legs)', () => {
  let saved: ActiveContract;
  let physics: Physics;
  let trooperData: ArchetypeData;
  const sharedTime = { elapsed: 0 };

  beforeAll(async () => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
    physics = await Physics.create();
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.flushQueries();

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
  });

  function spawnTrooper(atPos: THREE.Vector3 | undefined, scene: THREE.Scene): CharacterInstance {
    const c = new Character(trooperData);
    c.reset();
    if (atPos) c.root.position.copy(atPos);
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    return c;
  }

  function buildHarness(opts: { surrendered: boolean; enemyType?: EnemyId }) {
    const scene = new THREE.Scene();
    const viewScene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(76, 1440 / 900, 0.05, 100);
    const viewCam = new THREE.PerspectiveCamera(76, 1440 / 900, 0.02, 20);
    const kit = new Kit({
      hard: new THREE.MeshStandardMaterial(),
      soft: new THREE.MeshStandardMaterial(),
      decalRegions: undefined,
    } as never);
    const legs = new Legs(kit);
    viewScene.add(legs.root);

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

    const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
    const hands = {
      owns: false,
      L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
      R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
      endL: new THREE.Vector3(0, -1, 0), endR: new THREE.Vector3(0, -1, 0),
      own(on: boolean) { this.owns = on; },
      setHand(side: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) {
        const h = side === 'R' ? this.R : this.L;
        wristFrame(contact, palm, fingers, h.position, h.quaternion);
      },
      setProp() {}, solve() {}, propShown: () => false, prop() {},
      arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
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
      poseExecKnee: (kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive?: number) => legs.poseExecKnee(kneecapView, outKneecapView, drive),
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
    };

    const start = (): boolean => {
      if (opts.surrendered) {
        (s.e.char.anim as { setPosture?: (p: string) => void }).setPosture?.('kneel');
      }
      for (let i = 0; i < 60; i++) step();
      sceneStartElapsed = ctx.time.elapsed;
      return x.startOn(s, 'faceDent');
    };

    return { ctx, gore, player, x, s, legs, cam, viewCam, soundEvents, shakes, kicks, holsteredCalls, takeDamage, step, start };
  }

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: hits every machine check (stillness, strike travel/line/roll, contacts, sounds, blood, eyes, hip drop, knee stump, the knee's camera, the throw onto his back)`, () => {
      const h = buildHarness({ surrendered });
      const kills: { k: KillEvent; t: number }[] = [];
      const ends: number[] = [];
      let startElapsed = 0;
      h.ctx.events.on('enemy:killed', k => kills.push({ k, t: h.ctx.time.elapsed - startElapsed }));
      h.ctx.events.on('execution:end', () => ends.push(h.ctx.time.elapsed - startElapsed));

      expect(h.start()).toBe(true);
      startElapsed = h.ctx.time.elapsed;

      const dt = 1 / 60;
      const prevBonePos = TRUNK_BONES.map(() => new THREE.Vector3());
      const curBonePos = new THREE.Vector3();
      const stillStreak = TRUNK_BONES.map(() => 0);
      const maxStill = TRUNK_BONES.map(() => 0);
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
      // Where the player stood and looked as the knee landed, for the throw's measure.
      const eyeAtKnee = new THREE.Vector3();
      const awayAtKnee = new THREE.Vector3();
      let kneeSeen = false;

      // Step the whole scene plus a settle window after the player is free.
      const totalFrames = Math.ceil((LENGTH + 0.6) * 60);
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
        if (!kneeSeen && !h.s.e.alive) {
          kneeSeen = true;
          eyeAtKnee.copy(h.player.eye);
          awayAtKnee.set(-Math.sin(h.player.yaw), 0, -Math.cos(h.player.yaw));
        }
        // Measure trunk bone stillness while victim is alive (to the handoff: through the knee he is driven, not still).
        if (h.s.e.alive && t > 0.02 && t < THROWN - 0.01) {
          h.s.e.char.root.updateMatrixWorld(true);
          for (let bi = 0; bi < TRUNK_BONES.length; bi++) {
            const b = h.s.e.char.bones[TRUNK_BONES[bi]!]!;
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
      }

      const m = faceDentMetrics;
      const mode = surrendered ? 'kneel' : 'stand';

      // 1. No trunk bone still > 0.15 s while alive.
      const worstStill = Math.max(...maxStill);
      expect(worstStill, `${mode} victimStill (${maxStill.map(v => v.toFixed(3)).join(', ')})`).toBeLessThanOrEqual(0.15);

      // 2. Strike travel, straight line, acceleration, and zero wrist roll. Each blow travels at least 0.4 m and the arm
      //    or the leg does the work: most of that travel is the limb's own (measured on the screen, the body's drive left out).
      expect(m.punchTravelM, `${mode} punchTravelM`).toBeGreaterThanOrEqual(0.50);
      expect(m.punchArmTravelM, `${mode} punchArmTravelM (the arm's own)`).toBeGreaterThanOrEqual(0.4);
      expect(m.punchLineDevDeg, `${mode} punchLineDevDeg`).toBeLessThanOrEqual(8);
      expect(m.punchEndSpeed, `${mode} punch accelerates`).toBeGreaterThan(m.punchStartSpeed);
      expect(m.punchWristRollRatio, `${mode} punchWristRollRatio`).toBeLessThanOrEqual(0.30);
      expect(m.kneeTravelM, `${mode} kneeTravelM`).toBeGreaterThanOrEqual(0.40);
      expect(m.kneeLegTravelM, `${mode} kneeLegTravelM (the leg's own)`).toBeGreaterThanOrEqual(0.4);
      expect(m.kneeEndSpeed, `${mode} knee accelerates (${JSON.stringify(m)})`).toBeGreaterThan(m.kneeStartSpeed);

      // 3. Contact errors: punch knuckles <= 3 cm of nose at the punch; kneecap <= 4 cm of his face at the knee.
      expect(m.punchContactErrCm, `${mode} punchContactErrCm`).toBeLessThanOrEqual(3.0);
      expect(m.kneeContactErrCm, `${mode} kneeContactErrCm`).toBeLessThanOrEqual(4.0);

      // 4. All 10 required sounds fire within 1 frame of their cue.
      const frameTol = dt + 0.004;
      for (const [soundId, cueT] of REQUIRED_SOUNDS) {
        const match = h.soundEvents.find(e => e.id === soundId && Math.abs(e.t - cueT) <= frameTol);
        expect(match, `${mode} sound ${soundId} within 1 frame of ${cueT}s (heard: ${JSON.stringify(h.soundEvents.filter(e => e.id === soundId))})`).toBeTruthy();
      }

      // 5. Continuous surfaceBlood from punch (440 ms) to end of scene.
      expect(m.surfaceBloodTotalFrames, `${mode} surfaceBloodTotalFrames`).toBeGreaterThan(60);
      expect(m.surfaceBloodActiveFrames, `${mode} surfaceBloodActiveFrames`).toBe(m.surfaceBloodTotalFrames);

      // 6. Brief extras: standing hip drop >= 0.40 m by 820 ms (kneeling skips drop), eyes, hands on head, knee stump, kill.
      if (!surrendered) {
        expect(m.hipDropM, 'stand hipDropM by 820 ms').toBeGreaterThanOrEqual(0.40);
      } else {
        expect(m.hipDropM, 'kneel skips drop').toBeLessThan(0.12);
      }
      expect(m.dentSwapped).toBe(true);
      expect(m.eyeGibsAfterPunch).toBeGreaterThanOrEqual(1);
      expect(m.danglingEyeAttachedAfterPunch).toBe(true);
      expect(m.handsOnHeadFrames).toBeGreaterThanOrEqual(8);
      expect(m.handsOnHeadMaxErrCm).toBeLessThanOrEqual(4.0);
      expect(m.kneeStumpMounted).toBe(true);

      // 7. The knee beat's camera (owner, 2026-12-06). His head is the centre of the picture as the knee lands (within 5%
      //    of the crosshair) and near it from the grab on; the camera is pulled back (0.55 to 0.75 m from his head, so his
      //    shoulders, the knee and the burst fit); it never looks down at his knees or feet (never below KNEE_PITCH_FLOOR
      //    degrees from the grab to the end of the reveal); and the stump stays in the picture for a beat after the knee.
      expect(m.headOffCentrePct, `${mode} head off the crosshair at the knee (${m.headAtKnee.map(v => v.toFixed(1)).join(', ')})`).toBeLessThanOrEqual(5);
      expect(m.kneeBeatWorstOffPct, `${mode} head off the crosshair, grab to knee`).toBeLessThanOrEqual(9);
      expect(m.headDistM, `${mode} eye to his head at the knee`).toBeGreaterThanOrEqual(0.55);
      expect(m.headDistM, `${mode} eye to his head at the knee`).toBeLessThanOrEqual(0.75);
      expect(m.kneeBeatLowestPitchDeg, `${mode} lowest look, grab to reveal`).toBeGreaterThanOrEqual(KNEE_PITCH_FLOOR);
      expect(m.stumpHeldSec, `${mode} stump in the picture after the knee`).toBeGreaterThanOrEqual(0.3);
      // No snap anywhere in the camera: the most the look turns in one 1/60 s outside the two blows' own frames.
      expect(m.camWorstStepDeg, `${mode} biggest turn of the look in a frame (at ${m.camWorstStepAt.toFixed(3)} s)`).toBeLessThanOrEqual(2.6);
      // The leg comes up from under the picture: its hip end never above the bottom edge of the screen.
      expect(legFrames, `${mode} frames the leg is drawn`).toBeGreaterThanOrEqual(12);
      expect(hipHighest, `${mode} hip end of the thigh against the bottom edge (-1: on it)`).toBeLessThanOrEqual(-1.02);
      expect(thighNearest, `${mode} nearest the thigh comes to the eye`).toBeGreaterThanOrEqual(0.3);

      // 8. The throw (owner: "knock him all the way onto his back, so he falls away from you"). Settled, his chest faces
      //    up, his head is further from the player than his hips and his feet are nearer, and the knee moved him: no
      //    forward flop.
      const bones = h.s.e.char.bones;
      h.s.e.char.root.updateMatrixWorld(true);
      const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(bones[b]!.matrixWorld);
      const away = (p: THREE.Vector3) => p.clone().sub(eyeAtKnee).dot(awayAtKnee);
      const chestUp = new THREE.Vector3(0, 0, 1).applyQuaternion(bones[HB.chest]!.getWorldQuaternion(new THREE.Quaternion())).y;
      const hipsAway = away(at(HB.hips)), headAway = away(at(HB.head));
      const feetAway = (away(at(HB.footL)) + away(at(HB.footR))) / 2;
      expect(kneeSeen).toBe(true);
      expect(chestUp, `${mode} chest faces up when settled`).toBeGreaterThanOrEqual(0.7);
      expect(headAway - hipsAway, `${mode} head further from the player than his hips`).toBeGreaterThanOrEqual(0.35);
      expect(feetAway, `${mode} feet nearer the player than his head`).toBeLessThan(headAway - 0.5);
      expect(at(HB.hips).y, `${mode} hips on the floor`).toBeLessThan(0.3);
      expect(at(HB.head).y, `${mode} head end on the floor`).toBeLessThan(0.3);
      // The scene's own reading of it as it ends (the same numbers in the browser's metrics) agrees.
      expect(m.settledChestUp, `${mode} settledChestUp`).toBeGreaterThanOrEqual(0.7);
      expect(m.settledHeadAwayM, `${mode} settledHeadAwayM`).toBeGreaterThanOrEqual(0.35);
      expect(m.thrownM, `${mode} thrownM`).toBeGreaterThanOrEqual(0.5);
      // The hanging eye swung (it is a weight on a stalk, not a fixture).
      expect(m.eyeSwingDeg, `${mode} eyeSwingDeg`).toBeGreaterThanOrEqual(20);

      // Single kill (the handoff at THROWN), no camera shake and one kick at each blow, weapon drawn back, player free at the end & never hurt.
      expect(kills.length).toBe(1);
      expect(kills[0]!.k.damage.source).toBe('execute_faceDent');
      expect(Math.abs(kills[0]!.t - THROWN)).toBeLessThanOrEqual(frameTol);
      expect(h.shakes).toEqual([]);
      expect(h.kicks.length).toBe(2);
      expect(Math.abs(h.kicks[0]! - PUNCH)).toBeLessThanOrEqual(frameTol);
      expect(Math.abs(h.kicks[1]! - KNEE_HIT)).toBeLessThanOrEqual(frameTol);
      expect(h.takeDamage).not.toHaveBeenCalled();
      expect(ends.length).toBe(1);
      expect(Math.abs(ends[0]! - LENGTH)).toBeLessThanOrEqual(frameTol);
      expect(h.player.parked).toBe(false);
      // Leg hidden cleanly after knee drop.
      expect(h.legs.root.visible).toBe(false);

      h.gore.clear();
    });
  }

  it('aborted after punch and before knee: cleans up exec leg and deals single fallback kill without mounting kneeStump', () => {
    const h = buildHarness({ surrendered: false });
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
    expect(h.legs.root.visible).toBe(false);

    h.gore.clear();
  });
});

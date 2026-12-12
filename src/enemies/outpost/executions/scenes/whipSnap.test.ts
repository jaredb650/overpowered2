/**
 * Execution `whipSnap` (owner, 2026-12-08): only from behind a man crawling on his stomach; he is swung by one leg out to the
 * side, curling, and snapped; his flesh leaves the way of the snap; the held leg stays on a bare pelvis with a piece of spine,
 * the other leg goes; the leftover is thrown to the other side. Checked: the contract, who it is offered on, the room it asks
 * for, the arm's reach, and whole runs on the real Outpost, Executions and Gore (and one cut short).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { coneLog, GIB_CONES } from '../../../../gore/gibCone';
import { createGoreSystem } from '../../../../gore/index';
import { TestDummy } from '../../../../gore/testDummy';
import { pelvisSoup, snapTriangles, VERTEBRAE } from '../../../../gore/whipSnapModel';
import type { WhipSnapGore } from '../../../../gore/whipSnap';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { isSound, type Executions } from '../index';
import { allowedScenes } from '../pick';
import { roomClear, type PlaceWorld } from '../place';
import { SCENES } from '../registry';
import { checkScene, MAX_LENGTH_LONG, REACH, smoothAt, type PickFacts } from '../scene';
import whipSnap, { BODY_KEYS, CRACK, GRAB, GRIP_RADIUS, GRIP_UP, LENGTH, SNAP_BEARING, SWING, THROW, THROW_WAY, whipSnapMetrics } from './whipSnap';
import { clearFloor } from './whipSnapBody';

const facts = (over: Partial<PickFacts> = {}): PickFacts => ({
  body: 'floor', state: 'floor', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper',
  behind: true, legs: true, ...over,
});
const offered = (f: PickFacts): boolean => allowedScenes(SCENES, f).includes(whipSnap);

describe('whipSnap: the contract and who it is for', () => {
  it('keeps the scene contract, single and bare handed, with no slow motion cue', () => {
    expect(checkScene(whipSnap, { has: isSound } as unknown as ReadonlySet<string>)).toEqual([]);
    expect(whipSnap.length).toBeLessThanOrEqual(MAX_LENGTH_LONG);
    expect(whipSnap.left).toEqual([]);
    expect(whipSnap.props).toEqual([]);
    expect(GIB_CONES.execute_whipSnap?.cloud).toBe(false);
  });

  it('is offered only from behind a man face down on the floor, with both legs on, and not with the katana out', () => {
    expect(offered(facts())).toBe(true);
    expect(offered(facts({ behind: false }))).toBe(false);
    expect(offered(facts({ behind: undefined }))).toBe(false);
    expect(offered(facts({ legs: false }))).toBe(false);
    expect(offered(facts({ weapon: 'sword' }))).toBe(false);
    // Never a man on his feet or his knees, nor a ragdoll that may lie any way up.
    for (const body of ['stand', 'kneel', 'downed', 'back'] as const) expect(offered(facts({ body }))).toBe(false);
  });

  it('asks for room to swing: a wall within it and it is not placed', () => {
    // A wall `x` metres to the player's right of the spot (the player faces -Z, so their right is +X).
    const wallAt = (x: number): PlaceWorld => ({
      overlapCapsule: () => false,
      sweepCapsule: () => null,
      raycastInto: (o, d, max) => d.x > 1e-6 && (x - o.x) / d.x >= 0 && (x - o.x) / d.x <= max,
    });
    expect(roomClear(wallAt(1.2), new THREE.Vector3(), 0, whipSnap.room!)).toBe(false);
    expect(roomClear(wallAt(3), new THREE.Vector3(), 0, whipSnap.room!)).toBe(true);
  });

  it('keeps the hand within the arm reach of the eye the whole swing, one smooth path through its keys', () => {
    for (let t = GRAB; t <= THROW + 1e-9; t += 1 / 120) {
      const grip = new THREE.Vector3(...([0, 1, 2].map(c => smoothAt(BODY_KEYS, t, k => k.grip[c]!)) as [number, number, number]));
      const drop = smoothAt(whipSnap.camera, t, k => k.drop ?? 0);
      const eye = new THREE.Vector3(0, 1.62 - 0.9 - drop, 0);
      // Over the eye the sleeve's cut end cannot show; under it the palm (a hand's half thickness off the grip) is held to REACH.
      if (grip.y <= eye.y) expect(grip.distanceTo(eye) - GRIP_RADIUS, `t ${t.toFixed(3)}`).toBeLessThanOrEqual(REACH);
    }
  });

  it('never turns a way down through the floor', () => {
    const way = new THREE.Vector3(0.6, -0.8, 0);
    const from = new THREE.Vector3(0, 0.3, 0);
    clearFloor(way, from, 0.6, 0.1);
    expect(way.length()).toBeCloseTo(1, 6);
    expect(from.y + way.y * 0.6).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(way.x).toBeGreaterThan(0);
  });

  it('builds a pelvis with only the held side socket filled, and a spine, within a small budget', () => {
    const t = snapTriangles();
    expect(t.pelvis).toBeGreaterThan(1500);
    expect(t.pelvis + t.vertebrae).toBeLessThan(12000);
    // The two pelvises differ: the ball of the thigh bone is on the held side alone.
    const reach = (s: ReturnType<typeof pelvisSoup>, side: number): number => {
      let low = 0;
      for (let i = 0; i < s.pos.length; i += 3) if (s.pos[i]! * side > 0.07) low = Math.min(low, s.pos[i + 1]!);
      return low;
    };
    expect(reach(pelvisSoup(-1), -1)).toBeLessThan(-0.18);
    expect(reach(pelvisSoup(-1), 1)).toBeGreaterThan(-0.17);
  });
});

// ---------------------------------------------------------------------------------------------
// Whole runs on Outpost + Executions + Gore + HumanoidAnimator
// ---------------------------------------------------------------------------------------------

async function harness() {
  const ctx = makeCtx();
  const physics = await Physics.create();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(80, 1.6, 0.1, 100);
  const viewCam = new THREE.PerspectiveCamera(58, 1.6, 0.01, 12);
  const player = {
    position: new THREE.Vector3(0, 0, 6), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, -0.45, -0.89).normalize(),
    eye: new THREE.Vector3(0, 1.62, 6), yaw: 0, pitch: -0.45, alive: true, grounded: true, state: 'ground', parked: false,
    crouching: false, speed: 0, grace: 0, health: 60, maxHealth: 100, armor: 10, maxArmor: 100, damage: 0,
    park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
    carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.62, p.z); },
    unpark(g = 0) { this.parked = false; this.grace = g; },
    heal() {}, addArmor() {},
    takeDamage(d: { amount: number }) { if (!this.parked && this.grace <= 0) this.damage += d.amount; },
  };
  const sounds: string[] = [];
  Object.assign(ctx as unknown as Record<string, unknown>, {
    player, physics,
    render: {
      ...ctx.render, scene, camera: cam, viewCamera: viewCam, beforeDraw: new Set<() => void>(),
      materials: { patch: <T>(m: T) => m }, decals: { add() {}, splat() {}, clear() {} }, shake: vi.fn(), setViewOccluder: vi.fn(),
    },
    camera: { addTrauma: vi.fn(), kick: vi.fn(), fovPunch: vi.fn() },
    audio: { play: (id: string) => { sounds.push(id); }, play3d: (id: string) => { sounds.push(id); }, duck: () => {} },
    weapons: { current: 'smg', setHolstered: vi.fn() },
    hud: { feed: () => {}, follow: () => () => {} },
    input: { labelFor: () => 'F' },
    progression: { isActive: () => false },
  });
  const baseFx = ctx.fx as unknown as Record<string | symbol, unknown>;
  (ctx as unknown as { fx: unknown }).fx = new Proxy(baseFx, { get: (target, prop) => target[prop] ?? (() => {}) });

  const gore = createGoreSystem(ctx as unknown as Ctx);
  (ctx as unknown as { gore: unknown }).gore = gore;
  gore.init();
  const gibbed = new Set<CharacterInstance>();
  const gibSources: string[] = [];
  const gib = gore.gib.bind(gore);
  vi.spyOn(gore, 'gib').mockImplementation((char, center, force, dmg) => {
    gibbed.add(char);
    gibSources.push(dmg?.source ?? '');
    gib(char, center, force, dmg);
  });

  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hand = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 });
  const hands = {
    owns: false, L: hand(), R: hand(), endL: new THREE.Vector3(-0.32, -0.4, -0.15), endR: new THREE.Vector3(0.32, -0.4, -0.15),
    own(on: boolean) { this.owns = on; },
    setHand(side: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) {
      const h = side === 'R' ? this.R : this.L;
      wristFrame(contact, palm, fingers, h.position, h.quaternion);
    },
    setProp: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as unknown as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(cam.matrixWorldInverse),
    spatter: vi.fn(),
  };

  const bodies: { e: { position: THREE.Vector3; yaw: number }; char: CharacterInstance; anim: HumanoidAnimator }[] = [];
  (ctx as unknown as { characters: unknown }).characters = {
    spawn: (id: 'trooper', at?: THREE.Vector3) => {
      const arch = archetypeById(id);
      const rig = rigFor(arch);
      const dummy = new TestDummy(rig);
      if (at) dummy.root.position.copy(at);
      scene.add(dummy.root);
      const char = dummy as unknown as CharacterInstance & { anim: HumanoidAnimator; release(): void };
      char.anim = new HumanoidAnimator(dummy.bones, rig, arch, dummy.root, new Set(), () => false);
      char.release = () => { dummy.root.removeFromParent(); };
      return char;
    },
    despawn: () => {}, update: () => {},
  };

  const manager = new EnemyManager(ctx as unknown as Ctx);
  (ctx as unknown as { enemies: unknown }).enemies = manager;
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;

  /** A floored man at z 4: `away` crawling from the player (the player at his feet), else facing them. */
  const spawn = (away: boolean) => {
    const pos = new THREE.Vector3(0, 0, 4);
    const e = o.enlistInto(o.muster(1, pos.clone()), 'trooper', pos.clone())!;
    const s = o.soldierOf(e)!;
    s.injuries.floored = true;
    e.yaw = away ? Math.PI : 0;
    const anim = (e.char as unknown as { anim: HumanoidAnimator }).anim;
    anim.setPosture('downed');
    bodies.push({ e: s.e, char: e.char, anim });
    return s;
  };

  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = ctx.time.realDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    x.update();
    for (const b of bodies) {
      if (!gibbed.has(b.char)) {
        b.char.root.position.copy(b.e.position);
        b.char.root.rotation.y = b.e.yaw;
        b.anim.update(dt, 0);
      }
      b.char.root.updateMatrixWorld(true);
    }
    cam.position.copy(player.eye);
    cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    viewCam.position.copy(cam.position);
    viewCam.quaternion.copy(cam.quaternion);
    viewCam.updateMatrixWorld(true);
    (x as unknown as { late(): void }).late();
    physics.step(dt);
    gore.update();
  };

  const whip = (gore as unknown as { whip: WhipSnapGore }).whip;
  /** The held pieces, as gore has them. */
  const legs = () => (whip as unknown as { legs: { thrown: boolean; live: boolean; joints: THREE.Vector3[]; pelvis: THREE.Object3D; piece: { root: THREE.Object3D; bones: THREE.Bone[] } }[] }).legs;
  return { ctx, x, gore, gibbed, gibSources, player, hands, sounds, spawn, frame, whip, legs, physics };
}

describe('whipSnap: whole runs on Outpost + real Gore', () => {
  let saved: ActiveContract;
  let savedDoc: unknown;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
    savedDoc = (globalThis as { document?: unknown }).document;
    delete (globalThis as { document?: unknown }).document;
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
    if (savedDoc !== undefined) (globalThis as { document?: unknown }).document = savedDoc;
  });

  it('is not played on a man crawling toward the player', async () => {
    const g = await harness();
    const s = g.spawn(false);
    for (let i = 0; i < 20; i++) g.frame();
    g.x.startOn(s, 'whipSnap');
    expect(g.x.metrics.id).not.toBe('whipSnap');
  });

  it('swings him by the right ankle, snaps him, leaves the leg on the bare pelvis and throws it the other way', async () => {
    const g = await harness();
    const s = g.spawn(true);
    for (let i = 0; i < 20; i++) g.frame();
    const e = s.e;
    const char = e.char;
    expect(g.x.startOn(s, 'whipSnap')).toBe(true);
    expect(g.x.metrics.id).toBe('whipSnap');
    // The player is put at his feet end, behind him, and he is not turned or slid.
    for (let i = 0; i < 13; i++) g.frame();
    expect(g.player.position.z).toBeGreaterThan(e.position.z + 1.4);
    expect(Math.abs(g.player.position.x - e.position.x)).toBeLessThan(0.05);
    expect(Math.abs(Math.abs(e.yaw) - Math.PI)).toBeLessThan(1e-6);

    const bonePos = (i: number) => new THREE.Vector3().setFromMatrixPosition(char.bones[i]!.matrixWorld);
    let ran = 13 / 60;
    const until = (t: number) => {
      while (ran < t - 1e-9) {
        g.frame();
        ran += 1 / 60;
      }
    };
    // Held by the ankle: the ankle is the grip's distance from the palm, and goes where the hand goes, off the floor.
    until(SWING);
    expect(bonePos(HB.footR).y).toBeGreaterThan(1.1);
    const palm = g.hands.R.position;
    const ankleView = bonePos(HB.footR).applyMatrix4(g.ctx.render.camera.matrixWorldInverse);
    expect(ankleView.distanceTo(palm)).toBeLessThan(GRIP_UP + 0.12);
    expect(whipSnapMetrics.gripErrCm).toBeLessThan(0.5);
    // Curled: the far end of him points well away from the way his shin does.
    expect(whipSnapMetrics.curlSwingDeg).toBeGreaterThan(70);
    // His head is out to the player's left as the swing goes right.
    expect(bonePos(HB.head).x).toBeLessThan(bonePos(HB.footR).x - 0.5);
    expect(e.alive).toBe(true);

    until(CRACK + 1 / 60);
    expect(e.alive).toBe(false);
    expect(g.x.metrics.kills).toBe(1);
    expect(g.gibSources).toEqual(['execute_whipSnap']);
    // Straight as it breaks, out to the player's right, and everything thrown that way (the player faces -Z: right is +X).
    expect(whipSnapMetrics.curlCrackDeg).toBeLessThan(60);
    expect(whipSnapMetrics.snapDir[0]).toBeGreaterThan(0.95);
    expect(SNAP_BEARING).toBeGreaterThan(60);
    expect(coneLog.flat[0]).toBeGreaterThan(0.95);
    expect(coneLog.slowest).toBeGreaterThan(3);
    // His arms and his other leg leave with it; the held leg is not among them and his head has gone to pieces.
    expect(coneLog.limbs).toBe(3);
    expect(whipSnapMetrics.held).toBe(true);
    expect(g.legs()).toHaveLength(1);
    const leg = g.legs()[0]!;
    expect(leg.thrown).toBe(false);
    expect(leg.pelvis.parent).toBe(leg.piece.bones[HB.thighR]);
    expect(leg.joints).toHaveLength(VERTEBRAE + 1);

    // Held up: the piece's ankle stays with the hand, and the spine hangs down off the pelvis.
    until(1.5);
    expect(leg.thrown).toBe(false);
    const foot = new THREE.Vector3().setFromMatrixPosition(leg.piece.bones[HB.footR]!.matrixWorld);
    expect(foot.applyMatrix4(g.ctx.render.camera.matrixWorldInverse).distanceTo(g.hands.R.position)).toBeLessThan(GRIP_UP + 0.12);
    expect(leg.joints[VERTEBRAE]!.y).toBeLessThan(leg.joints[0]!.y - 0.1);

    until(THROW + 2 / 60);
    expect(whipSnapMetrics.thrown).toBe(true);
    expect(leg.thrown).toBe(true);
    // The other side from the snap.
    expect(whipSnapMetrics.throwDir[0]).toBeLessThan(-4);
    expect(THROW_WAY[0]).toBeLessThan(0);
    const from = new THREE.Vector3().setFromMatrixPosition(leg.piece.bones[HB.thighR]!.matrixWorld);

    until(LENGTH + 0.9);
    expect(g.player.parked).toBe(false);
    expect(g.x.active).toBe(false);
    expect(g.player.damage).toBe(0);
    const to = new THREE.Vector3().setFromMatrixPosition(leg.piece.bones[HB.thighR]!.matrixWorld);
    expect(to.x).toBeLessThan(from.x - 1);
    expect(to.y).toBeGreaterThan(-0.2);
    for (const id of ['exec_spear_grab', 'bullet_crack', 'torso_gib', 'gib_rain', 'club_swing']) expect(g.sounds).toContain(id);
    // A reset clears whatever is still swinging.
    g.gore.reset();
    expect(g.whip.count).toBe(0);
  });

  it('cut short with the leg in the hand, drops it; cut short before the crack, leaves no piece', async () => {
    const g = await harness();
    const s = g.spawn(true);
    for (let i = 0; i < 20; i++) g.frame();
    expect(g.x.startOn(s, 'whipSnap')).toBe(true);
    for (let i = 0; i < Math.round(1.3 * 60); i++) g.frame();
    expect(g.legs()[0]!.thrown).toBe(false);
    g.x.abort('test');
    expect(g.legs()[0]!.thrown).toBe(true);
    expect(g.player.parked).toBe(false);
    for (let i = 0; i < 30; i++) g.frame();

    const h = await harness();
    const t = h.spawn(true);
    for (let i = 0; i < 20; i++) h.frame();
    expect(h.x.startOn(t, 'whipSnap')).toBe(true);
    for (let i = 0; i < 30; i++) h.frame();
    h.x.abort('test');
    expect(t.e.alive).toBe(false);
    expect(h.whip.count).toBe(0);
    for (let i = 0; i < 30; i++) h.frame();
  });
});

/**
 * The bone spear execution (three blows: a chop that breaks his upper arm, a chop that breaks his elbow the wrong way and
 * puts the bone out, his own forearm rammed through his face): its times and contract, where the hands are keyed, the
 * curves the hook drives the arm and the spear by, and the whole scene on the real Outpost with the engine pieces
 * (gore/breaks.ts) recorded: each called once, on its frame, in order, one kill, his head left on, the player never hurt
 * and the clock never scaled.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { LimpArm } from '../../../../gore/limpArm';
import { makeCtx } from '../../../../sandbox/harness';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH, MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, maxLength, type Cue, type PickFacts } from '../scene';
import boneSpear, {
  AIMED, BACK, CHOP1, CHOP2, DEPTH, DRAW, GRAB, HELD, HYPER, KILL_SPEC, LENGTH, LETGO, LUNGE, PULLED, RAM, REACH_HELD, STEP_BACK, TAUT,
  THROUGH, TOP1, TOP2, boneSpearMetrics, holdReach, standoff, through,
} from './boneSpear';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const facts: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: false, weapon: 'smg', type: 'trooper' };

describe('the bone spear scene: its numbers and contract', () => {
  it('is the registry\'s boneSpear, real, for a man on his feet or his knees', () => {
    expect(SCENES.find(s => s.id === 'boneSpear')).toBe(boneSpear);
    expect(boneSpear.placeholder).toBeFalsy();
    expect(boneSpear.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract', () => {
    expect(checkScene(boneSpear, sounds)).toEqual([]);
  });

  it('is a long scene: 2.30 s, over the 1.6 of the other bare-hand scenes and inside the 2.4 the owner allowed', () => {
    expect(boneSpear.long).toBe(true);
    expect(LENGTH).toBeCloseTo(2.3, 6);
    expect(boneSpear.length).toBe(LENGTH);
    expect(LENGTH).toBeGreaterThan(MAX_LENGTH);
    expect(MAX_LENGTH_LONG).toBe(2.4);
    expect(maxLength(boneSpear)).toBe(2.4);
    // A scene that does not ask for it keeps its own limit.
    expect(maxLength({})).toBe(1.6);
    expect(maxLength({ blade: true })).toBe(2.1);
    expect(checkScene({ ...boneSpear, long: undefined }, sounds).some(p => p.includes('length'))).toBe(true);
  });

  it('timeline: grab 0.22, held 0.42, chop 0.60, taut 0.94, chop 1.12, aimed 1.52, back 1.60, ram and kill 1.70, through 1.76, let go 1.92, draw 2.15', () => {
    expect([GRAB, HELD, TOP1, CHOP1, TAUT, TOP2, CHOP2, AIMED, BACK, RAM, THROUGH, LETGO, DRAW, LENGTH])
      .toEqual([0.22, 0.42, 0.5, 0.6, 0.94, 1.0, 1.12, 1.52, 1.6, 1.7, 1.76, 1.92, 2.15, 2.3]);
    const beats = [0.2, GRAB, HELD, TOP1, CHOP1, TAUT, TOP2, CHOP2, AIMED, BACK, RAM, THROUGH, LETGO, DRAW, LENGTH];
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    expect(boneSpear.killAt).toBe(RAM);
    expect(boneSpear.drawAt).toBe(DRAW);
    expect(boneSpear.tail ?? 0).toBe(0);
  });

  it('each chop has a wind-up: the hand is still at the top before it comes down, and comes down in under 0.1 s', () => {
    for (const [top, hit] of [[TOP1, CHOP1], [TOP2, CHOP2]] as const) {
      const keys = boneSpear.right;
      const a = keys.find(k => Math.abs(k.t - top) < 1e-9)!;
      const b = keys[keys.indexOf(a) + 1]!;
      const land = keys.find(k => Math.abs(k.t - hit) < 1e-9)!;
      if (!('view' in a.at) || !('view' in b.at) || !('view' in land.at)) throw new Error('chop keys are view keys');
      // Held at the top: a second key 0.04 s or more later within 1 cm of the first.
      expect(b.t - a.t).toBeGreaterThanOrEqual(0.04 - 1e-9);
      expect(new THREE.Vector3(...a.at.view).distanceTo(new THREE.Vector3(...b.at.view))).toBeLessThan(0.01);
      // Down from above: 20 cm of drop or more, in 0.1 s or less, speeding up all the way.
      expect(a.at.view[1] - land.at.view[1]).toBeGreaterThan(0.19);
      expect(hit - b.t).toBeLessThanOrEqual(0.1);
      expect(land.ease).toBe('in');
    }
    // The second is the bigger: from higher, onto a point nearer the middle of the screen.
    const y = (t: number) => (boneSpear.right.find(k => Math.abs(k.t - t) < 1e-9)!.at as { view: readonly number[] }).view[1]!;
    expect(y(TOP2)).toBeGreaterThan(y(TOP1));
  });

  it('the left hand takes his left wrist at the grab and every keyed spot is within reach', () => {
    const grab = boneSpear.left.find(k => Math.abs(k.t - GRAB) < 1e-9)!;
    expect('on' in grab.at && grab.at.on).toBe('wristL');
    for (const keys of [boneSpear.left, boneSpear.right]) {
      for (const k of keys) {
        if (!('view' in k.at)) continue;
        const [x, yy, z] = k.at.view;
        if (yy > -0.4) expect(Math.hypot(x, yy, z)).toBeLessThanOrEqual(REACH + 1e-6);
      }
      const last = keys[keys.length - 1]!;
      expect(last.t).toBeLessThanOrEqual(DRAW);
      expect('view' in last.at && last.at.view[1]).toBeLessThanOrEqual(-0.4);
    }
    // The right hand is out of the picture for the spear: the left does it alone.
    const after = boneSpear.right.filter(k => k.t >= AIMED - 0.03);
    expect(after.length).toBeGreaterThan(0);
    for (const k of after) expect('view' in k.at && k.at.view[1]).toBeLessThanOrEqual(-0.4);
  });

  it('needs his head and the arm at the player\'s right hand; never plays with the katana out when a katana scene can', () => {
    expect(boneSpear.allowed!(facts)).toBe(true);
    expect(boneSpear.allowed!({ ...facts, headWhole: false })).toBe(false);
    expect(boneSpear.allowed!({ ...facts, armR: false })).toBe(false);
    expect(boneSpear.allowed!({ ...facts, armL: false })).toBe(true);
    expect(boneSpear.weapons).toBeUndefined();
    // In the ordinary pool for a standing and a kneeling man, and not offered for one on the floor.
    expect(allowedScenes(SCENES, facts).includes(boneSpear)).toBe(true);
    expect(allowedScenes(SCENES, { ...facts, body: 'kneel', state: 'surrendered' }).includes(boneSpear)).toBe(true);
    expect(allowedScenes(SCENES, { ...facts, body: 'floor', state: 'floor' }).includes(boneSpear)).toBe(false);
  });

  it('his root is still for ROOT_STILL before the ram, and no key sets `drop` (a kneeling man stays on his knees)', () => {
    const last = boneSpear.victim[boneSpear.victim.length - 1]!;
    expect(last.t).toBeLessThanOrEqual(RAM - ROOT_STILL + 1e-9);
    for (const k of boneSpear.victim) expect('drop' in k.shape).toBe(false);
    // From the grab on his left arm is the scene's: every key leaves it out of his own posture.
    for (const k of boneSpear.victim) if (k.t >= GRAB) expect(k.shape.rightOnly).toBe(1);
  });

  it('the player steps back for the length of his forearm and takes part of it back with the lunge', () => {
    const s = boneSpear.steps!;
    expect(Math.min(...s.map(k => k.fwd))).toBeCloseTo(-STEP_BACK, 6);
    expect(s[s.length - 1]!.fwd).toBeCloseTo(-(STEP_BACK - LUNGE), 6);
    expect(s.every(k => k.right === 0)).toBe(true);
    // Not before the elbow is broken; back before the spear is level; the lunge lands with the ram.
    expect(s[0]!.t).toBeGreaterThan(CHOP2);
    expect(s.find(k => k.fwd === -STEP_BACK)!.t).toBeLessThan(AIMED);
    const lunge = s.find(k => Math.abs(k.fwd + (STEP_BACK - LUNGE)) < 1e-9)!;
    expect(Math.abs(lunge.t - RAM)).toBeLessThanOrEqual(0.05);
  });

  it('the kill is the ram: blunt, to the head (the damage model leaves a clubbed head on), dealt by the cue, thrown back', () => {
    expect(boneSpear.kill).toBeNull();
    expect(boneSpear.cues.some(c => 'call' in c && c.call === 'ram' && c.t === RAM)).toBe(true);
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(KILL_SPEC.slice).toBeUndefined();
    expect(KILL_SPEC.fling!.dir[2]).toBeLessThan(0);
  });

  it('cues: each blow has its call, its own sound, a shake that grows, and his scream; the camera is level at the end', () => {
    const at = (t: number): Cue[] => boneSpear.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    const snd = (t: number, id: string) => at(t).some(c => 'sound' in c && c.sound === id);
    expect(at(0.05).some(c => 'say' in c && c.say === 'victim')).toBe(true);
    expect(at(CHOP1).some(c => 'call' in c && c.call === 'chop1')).toBe(true);
    expect(snd(CHOP1, 'exec_chop_break')).toBe(true);
    expect(at(CHOP2).some(c => 'call' in c && c.call === 'chop2')).toBe(true);
    expect(snd(CHOP2, 'exec_elbow_snap')).toBe(true);
    expect(snd(RAM, 'exec_skull_through')).toBe(true);
    expect(snd(RAM, 'exec_skull_puncture')).toBe(true);
    expect(snd(RAM + 0.05, 'exec_bleed_gush')).toBe(true);
    expect(snd(CHOP1 + 0.03, 'vox_scream')).toBe(true);
    expect(snd(CHOP2 + 0.03, 'vox_scream')).toBe(true);
    const shake = (t: number) => (at(t).find(c => 'shake' in c) as { shake: number }).shake;
    expect(shake(CHOP1)).toBeLessThan(shake(CHOP2));
    expect(shake(CHOP2)).toBeLessThan(shake(RAM));
    // A whoosh before each blow, in the wind-up's fall.
    for (const hit of [CHOP1, CHOP2]) expect(boneSpear.cues.some(c => 'sound' in c && c.sound === 'knife_swing' && c.t < hit && c.t > hit - 0.12)).toBe(true);
    for (const c of boneSpear.cues) if ('sound' in c) expect(isSound(c.sound)).toBe(true);
    const cam = boneSpear.camera[boneSpear.camera.length - 1]!;
    expect([cam.yaw ?? 0, cam.pitch ?? 0, cam.drop ?? 0]).toEqual([0, 0, 0]);
    expect(cam.t).toBeLessThanOrEqual(LENGTH);
    // Nothing in it scales time: no cue is a slow-motion or a hit-stop (the contract has none to give).
    for (const c of boneSpear.cues) expect(Object.keys(c).some(k => /slow|stop|scale/i.test(k))).toBe(false);
  });
});

describe('the curves the hook drives', () => {
  it('the bone end never reaches his face before the ram: aimed 6 cm off, drawn back to 10, then in, faster all the way', () => {
    expect(standoff(AIMED)).toBeCloseTo(0.06, 6);
    expect(standoff(BACK)).toBeCloseTo(0.1, 6);
    let prev = standoff(BACK);
    let step = 0;
    for (let t = BACK + 1 / 120; t < RAM; t += 1 / 120) {
      const s = standoff(t);
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(prev + 1e-9);
      // Each step covers more than the last: it comes in speeding up.
      expect(prev - s).toBeGreaterThanOrEqual(step - 1e-9);
      step = prev - s;
      prev = s;
    }
    expect(standoff(RAM)).toBe(0);
    expect(standoff(RAM + 0.2)).toBe(0);
  });

  it('through his head in 0.06 s from the ram, most of it at once', () => {
    expect(through(RAM)).toBe(0);
    expect(through(RAM + 0.02)).toBeGreaterThan(0.6);
    expect(through(THROUGH)).toBe(1);
    expect(through(THROUGH + 1)).toBe(1);
    expect(THROUGH - RAM).toBeCloseTo(0.06, 6);
    // Its depth leaves the bone end out behind him: the back of his skull is 0.22 m in.
    expect(DEPTH).toBeGreaterThan(0.12);
    expect(DEPTH + 0.13).toBeGreaterThan(0.22);
    expect(DEPTH).toBeLessThan(0.22);
  });

  it('his wrist is held a little short of his arm\'s length for the first chop, hauled out past straight for the second, let in as the elbow goes', () => {
    const up = 0.3, fore = 0.25;
    expect(holdReach(HELD, up, fore)).toBeCloseTo(REACH_HELD * (up + fore), 6);
    expect(holdReach(CHOP1, up, fore)).toBeLessThan(up + fore);
    expect(holdReach(TAUT, up, fore)).toBeCloseTo(fore + up * PULLED, 6);
    expect(holdReach(CHOP2, up, fore)).toBeGreaterThan(up + fore);
    expect(holdReach(CHOP2 + 0.1, up, fore)).toBeLessThan(up + fore);
    // Room for the elbow to stand `HYPER` the wrong way with the two bones their own lengths.
    expect(holdReach(CHOP2 + 0.1, up, fore)).toBeLessThanOrEqual(up + fore * Math.cos(HYPER) + 0.12);
    expect(PULLED).toBeGreaterThan(1.05);
    expect(HYPER).toBeGreaterThan(0.5);
  });
});

// ---------------------------------------------------------------------------------------------
// On the real Outpost and Executions (the harness of headRip.test.ts, with gore's breaks recorded)
// ---------------------------------------------------------------------------------------------

function rigCharacter(id: EnemyId, at?: THREE.Vector3): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  if (at) root.position.copy(at);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  return {
    root, bones, rig, archetype: id,
    severed: new Set<GoreRegion>(), props: [],
    anim: { update() {}, trigger() {}, blendFrom() {}, scriptPosture() {} },
    update() {}, setLod() {}, fracture: vi.fn(() => true),
    setLookAt() {}, setLook() {}, attachProp() {}, detachProp() {}, addWound() {}, hideLimb() {},
  } as unknown as CharacterInstance;
}

function game() {
  const ctx = makeCtx();
  const log: { t: number; what: string }[] = [];
  let started = 0;
  const at = () => ctx.time.playerElapsed - started;
  const rec = (what: string) => log.push({ t: at(), what });

  const player = {
    position: new THREE.Vector3(0, 0, 5.6),
    eye: new THREE.Vector3(0, 1.72, 5.6),
    forward: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(),
    yaw: 0, pitch: 0, alive: true, state: 'ground', parked: false, grace: 0,
    health: 60, maxHealth: 100, armor: 10, maxArmor: 100,
    park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
    carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.72, p.z); },
    unpark(g = 0) { this.parked = false; this.grace = g; },
    heal(n: number) { this.health = Math.min(this.maxHealth, this.health + n); },
    addArmor(n: number) { this.armor = Math.min(this.maxArmor, this.armor + n); },
    takeDamage(d: { amount: number }) {
      if (this.parked || this.grace > 0) return;
      this.health = Math.max(0, this.health - d.amount);
      ctx.events.emit('player:damaged', { amount: d.amount, from: new THREE.Vector3() } as never);
    },
  };
  (ctx as unknown as { player: typeof player }).player = player;

  const cam = new THREE.PerspectiveCamera(80, 1.6);
  const viewCam = new THREE.PerspectiveCamera(80, 1.6);
  const beforeDraw = new Set<() => void>();
  (ctx as unknown as { render: unknown }).render = {
    ...ctx.render, scene: new THREE.Scene(), camera: cam, viewCamera: viewCam, beforeDraw,
    materials: { patch: <T>(m: T) => m },
  };
  (ctx as unknown as { camera: unknown }).camera = {
    addTrauma: (n: number) => rec(`camera.addTrauma(${n})`),
    kick: (a: number, b: number) => rec(`camera.kick(${a},${b})`),
    fovPunch: (a: number, b: number) => rec(`camera.fovPunch(${a},${b})`),
  };
  (ctx as unknown as { audio: unknown }).audio = { play: (id: string) => rec(id), duck() {} };
  (ctx as unknown as { fx: unknown }).fx = { bloodHit: () => rec('fx.bloodHit'), muzzleFlash: () => {}, sparks: () => {} };

  // Gore's breaks, recorded: a real arm (it is pure), the rest noted with the scene time.
  const arms: LimpArm[] = [];
  const calls: { t: number; what: string; depth?: number; dir?: THREE.Vector3; from?: THREE.Vector3; also?: number }[] = [];
  const breaks = {
    arm: vi.fn((char: CharacterInstance, side: 'L' | 'R') => {
      const a = new LimpArm().take(char, side);
      arms.push(a);
      calls.push({ t: at(), what: `arm ${side}` });
      return a;
    }),
    compound: vi.fn((_c: CharacterInstance, side: 'L' | 'R', dir: THREE.Vector3) => {
      calls.push({ t: at(), what: `compound ${side}`, dir: dir.clone() });
      return 0.13;
    }),
    tunnel: vi.fn((_c: CharacterInstance, from: THREE.Vector3, dir: THREE.Vector3, _r?: number, also?: readonly THREE.Object3D[]) => {
      calls.push({ t: at(), what: 'tunnel', from: from.clone(), dir: dir.clone(), also: also?.length ?? 0 });
      return true;
    }),
    thread: vi.fn((_c: CharacterInstance, _a: LimpArm, from: THREE.Vector3, dir: THREE.Vector3, depth: number) => {
      calls.push({ t: at(), what: 'thread', from: from.clone(), dir: dir.clone(), depth });
    }),
    drop: vi.fn((a: LimpArm) => {
      calls.push({ t: at(), what: 'drop' });
      a.release();
    }),
  };
  const gore = {
    breaks,
    headshot: vi.fn(), ragdoll: vi.fn(), fling: vi.fn(), wound: vi.fn(), sever: vi.fn(), holdPart: vi.fn(),
    downed: () => null, giveBack: () => false, update: () => {}, clear: () => {},
  };
  (ctx as unknown as { gore: unknown }).gore = gore;
  (ctx as unknown as { physics: unknown }).physics = {
    ...ctx.physics,
    radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false,
    sweepCapsule: () => null,
  };
  (ctx as unknown as { weapons: unknown }).weapons = { current: 'smg', setHolstered: (on: boolean) => rec(`holster(${on})`) };
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hands = {
    owns: false,
    L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    endL: new THREE.Vector3(0, -1, 0), endR: new THREE.Vector3(0, -1, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as unknown as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(cam.matrixWorldInverse),
  };
  (ctx as unknown as { hud: unknown }).hud = { feed: () => {}, follow: () => () => {} };
  (ctx as unknown as { input: unknown }).input = { labelFor: () => 'F' };
  (ctx as unknown as { characters: unknown }).characters = {
    spawn: (id: EnemyId, atPos: THREE.Vector3) => rigCharacter(id, atPos),
    despawn: () => {},
    update: () => {},
  };
  (ctx as unknown as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx as unknown as Ctx);
  (ctx as unknown as { enemies: unknown }).enemies = manager;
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
    // The world camera is the player's eye, as the game's camera rig has it.
    cam.position.copy(player.eye);
    cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    viewCam.updateMatrixWorld(true);
    (x as unknown as { late(): void }).late();
  };
  const man = (surrendered: boolean) => {
    const pos = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, pos.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', pos.clone())!)!;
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
    return x.startOn(s, 'boneSpear');
  };
  return { ctx, o, x, player, hands, gore, breaks, arms, calls, log, frame, man, start, now: at };
}

describe('the bone spear scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: takes his arm at the grab, breaks it at 0.60 and 1.12, rams it through his head at 1.70 (one kill, his head left on), free at 2.30`, () => {
      const g = game();
      const s = g.man(surrendered);
      for (let i = 0; i < 18; i++) g.frame();
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      const health = s.e.health;
      const frameT = 1 / 60 + 1e-6;

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('boneSpear');
      // Fire on the player through the scene and its 0.5 s of grace: none lands, and the clock is never scaled.
      for (let i = 0; i < Math.round(2.75 * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);

      // The engine pieces, once each, in order, on their frames.
      const call = (what: string) => g.calls.filter(c => c.what === what);
      expect(g.calls.map(c => c.what)).toEqual(['arm L', 'compound L', 'tunnel', 'thread']);
      expect(call('arm L')[0]!.t).toBeGreaterThanOrEqual(GRAB - 1e-6);
      expect(call('arm L')[0]!.t).toBeLessThan(GRAB + frameT);
      expect(call('compound L')[0]!.t).toBeGreaterThanOrEqual(CHOP2 - 1e-6);
      expect(call('compound L')[0]!.t).toBeLessThan(CHOP2 + frameT);
      expect(call('tunnel')[0]!.t).toBeGreaterThanOrEqual(RAM - 1e-6);
      expect(call('tunnel')[0]!.t).toBeLessThan(RAM + frameT);
      expect(call('thread')[0]!.t).toBeGreaterThanOrEqual(THROUGH - 1e-6);
      expect(call('thread')[0]!.t).toBeLessThan(THROUGH + frameT);
      expect(call('thread')[0]!.depth).toBeCloseTo(DEPTH * (s.e.char.rig.height / 1.85), 6);
      // It is gore's from there: the scene's end does not take the arm out of the hole.
      expect(g.breaks.drop).not.toHaveBeenCalled();

      // His arm: broken in the upper arm at the first chop, at the elbow at the second.
      const arm = g.arms[0]!;
      expect(arm.shaft).toBe(true);
      expect(arm.joint).toBe(true);
      expect(arm.hyper).toBe(HYPER);
      expect((s.e.char.fracture as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith(HB.upperArmL, 'limp');
      expect(boneSpearMetrics.chop1At).toBe(CHOP1);
      expect(boneSpearMetrics.chop2At).toBe(CHOP2);
      expect(boneSpearMetrics.tunnel).toBe(true);
      expect(boneSpearMetrics.spike).toBeCloseTo(0.13, 6);

      // The tunnel goes in at his face, along the line the spear came in on, within 30 degrees of straight through.
      const head = s.e.char.bones[HB.head]!;
      const tun = call('tunnel')[0]!;
      expect(tun.dir!.length()).toBeCloseTo(1, 6);
      // (Against the line from the eye to his head: the stand-in body here has no facing of its own to measure from.)
      const sight = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld).sub(g.player.eye).normalize();
      expect(THREE.MathUtils.radToDeg(sight.angleTo(tun.dir!))).toBeLessThan(30);
      expect(tun.from!.distanceTo(new THREE.Vector3().setFromMatrixPosition(head.matrixWorld))).toBeLessThan(0.2);

      // The hands: the left palm was on his wrist the whole time it held him; the edge of the right hand landed on his arm.
      expect(boneSpearMetrics.gripErrCm).toBeLessThan(0.1);
      expect(boneSpearMetrics.chopErrCm).toBeLessThan(0.5);
      // The bone end was never inside his face before the tunnel was there.
      expect(boneSpearMetrics.tipGap).toBeGreaterThan(0);
      expect(boneSpearMetrics.tipGap).toBeLessThan(0.06);
      // Kept bent the wrong way after the second chop, by at least the angle asked.
      expect(boneSpearMetrics.hyperDeg).toBeGreaterThanOrEqual(THREE.MathUtils.radToDeg(HYPER) - 1);
      // The broken upper arm was hauled out past its own length.
      expect(boneSpearMetrics.stretchPeak).toBeGreaterThan(1.1);

      // One kill, at the ram, blunt to the head: no burst, no cut, one ragdoll, thrown back.
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(RAM - 1e-6);
      expect(kills[0]!.t).toBeLessThan(RAM + frameT);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_boneSpear');
      expect(d.type).toBe('melee');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + KILL_SPEC.over, 6);
      expect(g.gore.headshot).not.toHaveBeenCalled();
      expect(g.gore.sever).not.toHaveBeenCalled();
      expect(g.gore.ragdoll).toHaveBeenCalledTimes(1);
      expect(g.gore.fling).toHaveBeenCalledTimes(1);
      expect(s.e.char.severed.has('head')).toBe(false);
      expect(g.x.metrics.kills).toBe(1);
      // His ragdoll was made from bones posed by their own turns: the arm was settled before the kill.
      const madeAt = (g.gore.ragdoll as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
      expect(madeAt).toBeGreaterThan((g.breaks.tunnel as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!);

      // The three new sounds on their frames, and the shakes.
      const first = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(Math.abs(first('exec_chop_break') - CHOP1)).toBeLessThanOrEqual(frameT);
      expect(Math.abs(first('exec_elbow_snap') - CHOP2)).toBeLessThanOrEqual(frameT);
      expect(Math.abs(first('exec_skull_through') - RAM)).toBeLessThanOrEqual(frameT);
      expect(g.log.filter(l => l.what.startsWith('camera.addTrauma')).length).toBe(3);

      // Free once, at the end, where the lunge left the player: 12 cm back from the stand spot.
      expect(ends.length).toBe(1);
      expect(Math.abs(ends[0]! - LENGTH)).toBeLessThanOrEqual(frameT);
      expect(g.player.parked).toBe(false);
    });
  }

  it('interrupted before the ram: one kill, his arm given back to his ragdoll, no tunnel', () => {
    const g = game();
    const s = g.man(false);
    for (let i = 0; i < 18; i++) g.frame();
    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', k => kills.push(k));
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < Math.round(1.3 * 60); i++) g.frame();
    expect(g.arms.length).toBe(1);
    g.ctx.events.emit('execution:abort', { reason: 'test' } as never);
    for (let i = 0; i < 10; i++) g.frame();
    expect(kills.length).toBe(1);
    expect(g.breaks.tunnel).not.toHaveBeenCalled();
    expect(g.breaks.thread).not.toHaveBeenCalled();
    expect(g.breaks.drop).toHaveBeenCalledTimes(1);
    expect(g.arms[0]!.body).toBeNull();
    expect(s.e.char.bones[HB.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(s.e.char.bones[HB.foreArmL]!.matrixAutoUpdate).toBe(true);
  });

  it('a man whose left arm is gone is never given this scene', () => {
    const g = game();
    const s = g.man(false);
    (s.e.char.severed as Set<GoreRegion>).add('armL');
    for (let i = 0; i < 18; i++) g.frame();
    g.start(s);
    expect(g.x.metrics.id).not.toBe('boneSpear');
  });
});

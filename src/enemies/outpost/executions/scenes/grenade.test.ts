/**
 * The grenade execution (stage C2, build plan section 6 "All scenes" and "Stage C2: grenade"):
 * contract and timing, real `buildGrenade` socket and parts check, zero roll about -Z, frame hook vest
 * contact and pin/spoon animation, and full Outpost integration tests (kick alive along lane, reward at
 * kick, free grenade count unchanged, tail blast at 2.05 s with radius 7 / damage 190 / zero player damage
 * / no hit-stop, mid-air kill counted once, and overlapping tails cleaned up).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, EnemyInstance, ExplosionSpec, KillEvent } from '../../../../core/gameplay';
import { rigInfo } from '../../../../gore/rigInfo';
import { makeCtx } from '../../../../sandbox/harness';
import { makeRange } from '../../../../weapons/testkit';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { buildGrenade } from '../../../../weapons/viewmodels/models/devices';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { Enemy } from '../../../Enemy';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { checkScene, victimPoint, type Cue, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import grenade, {
  AWAY,
  BLAST,
  BLAST_DAMAGE,
  BLAST_RADIUS,
  GRAB,
  HOLD,
  KICK_HIT,
  KICK_SPEED,
  KICK_START,
  KICK_UP,
  ORIGIN_IN_WRIST,
  PIN,
  STUFF,
  VEST_HOLD_OFF,
  VEST_OFF,
  YAW,
  grenadeKey,
  stuffWeight,
} from './grenade';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

/** Wrist frame built from a view-space HandKey (viewmodels/execution.ts `wristFrame`). */
function wristOf(k: { at: HandKey['at']; palm: V3; fingers: V3 }): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(v((k.at as { view: V3 }).view), v(k.palm), v(k.fingers), p, q);
  return { p, q };
}

/** The `hold` socket's frame in grenade space. */
const GRIP_Q = (() => {
  const z = v(HOLD.fingers).negate().normalize();
  const x = v(HOLD.side);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();
const propOf = (wrist: THREE.Quaternion): THREE.Quaternion => wrist.clone().multiply(GRIP_Q.clone().invert());
const originOf = (w: { p: THREE.Vector3; q: THREE.Quaternion }): THREE.Vector3 => ORIGIN_IN_WRIST.clone().applyQuaternion(w.q).add(w.p);
const negZOf = (wrist: THREE.Quaternion): THREE.Vector3 => new THREE.Vector3(0, 0, -1).applyQuaternion(propOf(wrist));

describe('the grenade scene: its numbers and contract', () => {
  it('is the registry\'s grenade, real, for stand and kneel (covers stand, kneel, cower, panic)', () => {
    expect(SCENES.find(s => s.id === 'grenade')).toBe(grenade);
    expect(grenade.placeholder).toBeFalsy();
    expect(grenade.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(grenade, sounds)).toEqual([]);
  });

  it('held 1.10 s, draw at 0.95 s, blast at 2.05 s in tail with hook-driven kill (S1)', () => {
    expect(grenade.length).toBeCloseTo(1.1, 6);
    expect(grenade.drawAt).toBeCloseTo(0.95, 6);
    expect(grenade.killAt).toBeCloseTo(2.05, 6);
    expect(grenade.kill).toBeNull();
    expect(grenade.tail ?? 0).toBeGreaterThanOrEqual(BLAST - grenade.length);
  });

  it('needs a clear kick lane and nothing else (G2)', () => {
    const f: PickFacts = { body: 'stand', state: 'mortal', headWhole: false, armR: false, armL: false, lane: true, weapon: 'smg', type: 'trooper' };
    expect(grenade.allowed!(f)).toBe(true);
    expect(grenade.allowed!({ ...f, lane: false })).toBe(false);
  });

  it('keys match the beat sheet: grab 0.20, pin 0.45, stuff 0.55, away 0.70, kick 0.75-0.80, blast 2.05', () => {
    expect(GRAB).toBeCloseTo(0.2, 6);
    expect(PIN).toBeCloseTo(0.45, 6);
    expect(STUFF).toBeCloseTo(0.55, 6);
    expect(AWAY).toBeCloseTo(0.7, 6);
    expect(KICK_START).toBeCloseTo(0.75, 6);
    expect(KICK_HIT).toBeCloseTo(0.8, 6);
    expect(BLAST).toBeCloseTo(2.05, 6);
    // Left hand takes vest strap at 0.20, both hands off screen by 0.70 (well before kick and drawAt).
    const on = grenade.left.filter(k => 'on' in k.at);
    expect(on.length).toBeGreaterThanOrEqual(2);
    expect(on[0]!.t).toBeCloseTo(GRAB, 6);
    expect((on[0]!.at as { on: string }).on).toBe('collar');
    expect(grenade.left[grenade.left.length - 1]!.t).toBeLessThanOrEqual(AWAY);
    expect(grenade.right[grenade.right.length - 1]!.t).toBeLessThanOrEqual(AWAY);
    expect((grenade.left[grenade.left.length - 1]!.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
    expect((grenade.right[grenade.right.length - 1]!.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
  });

  it('cues cover all required sounds and calls at the exact beat times (S16)', () => {
    const has = (t: number, f: (c: Cue) => boolean): boolean => grenade.cues.some(c => Math.abs(c.t - t) < 1e-9 && f(c));
    expect(has(GRAB, c => 'sound' in c && c.sound === 'gear_rustle')).toBe(true);
    expect(has(PIN, c => 'sound' in c && c.sound === 'grenade_pin')).toBe(true);
    expect(has(STUFF, c => 'sound' in c && c.sound === 'gear_rustle')).toBe(true);
    expect(has(KICK_START, c => 'sound' in c && c.sound === 'kick_swing')).toBe(true);
    expect(has(KICK_START, c => 'call' in c && c.call === 'kickStart')).toBe(true);
    expect(has(KICK_HIT, c => 'sound' in c && c.sound === 'kick_hit')).toBe(true);
    expect(has(KICK_HIT, c => 'sound' in c && c.sound === 'vox_scream')).toBe(true);
    expect(has(KICK_HIT, c => 'call' in c && c.call === 'kickHit')).toBe(true);
    expect(has(BLAST, c => 'call' in c && c.call === 'blast')).toBe(true);
  });

  it('contact is measured at 0.56 s on sternum against the grenade hold socket', () => {
    expect(grenade.contact).toEqual({ t: STUFF + 0.01, at: 'sternum', off: VEST_HOLD_OFF, prop: 'grenade', socket: 'hold' });
    // Prop stays shown through contact.t before hiding when the right hand releases.
    const show = grenade.props.find(p => p.prop === 'grenade' && p.show);
    const hide = grenade.props.find(p => p.prop === 'grenade' && !p.show);
    expect(show?.hand).toBe('R');
    expect(hide?.t).toBeGreaterThan(grenade.contact!.t);
    expect(hide?.t).toBeLessThan(AWAY);
  });
});

describe('the grenade scene: real buildGrenade model and zero roll (S6)', () => {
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
    model = buildGrenade(kit);
    model.root.position.set(0, 0, 0);
    model.root.quaternion.identity();
    model.root.updateMatrixWorld(true);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('HOLD socket and ORIGIN_IN_WRIST match buildGrenade\'s real hold socket', () => {
    const hold = model.sockets.hold!;
    expect(hold).toBeDefined();
    const originInHold = new THREE.Vector3(0, 0, 0).applyMatrix4(hold.matrixWorld.clone().invert());
    expect(originInHold.distanceTo(ORIGIN_IN_WRIST)).toBeLessThan(0.0005);
    const q = new THREE.Quaternion().setFromRotationMatrix(hold.matrixWorld);
    expect(deg(q.angleTo(GRIP_Q))).toBeLessThan(0.05);
  });

  it('moving parts pin and spoon exist on buildGrenade', () => {
    expect(model.parts.pin).toBeDefined();
    expect(model.parts.spoon).toBeDefined();
  });

  it('grenadeKey puts the grenade centre at `at` with the asked pitch and fixed yaw', () => {
    const at: V3 = [0.05, -0.05, -0.36];
    for (const pitch of [-0.25, 0, 0.2]) {
      const w = wristOf(grenadeKey(0, at, pitch));
      expect(originOf(w).distanceTo(v(at))).toBeLessThan(1e-6);
      // Local X axis is always rotated by fixed YAW about +Y (never rolls).
      const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(propOf(w.q));
      expect(xAxis.distanceTo(new THREE.Vector3(Math.cos(YAW), 0, -Math.sin(YAW)))).toBeLessThan(1e-6);
    }
  });

  it('every right-hand key turns about one axis orthogonal to -Z and stays under 25 deg between neighbours', () => {
    const right = grenade.right;
    const first = propOf(wristOf(right[0]!).q);
    let axis: THREE.Vector3 | null = null;
    for (let i = 0; i < right.length; i++) {
      const k = right[i]!;
      expect('view' in k.at).toBe(true);
      const q = propOf(wristOf(k).q);
      const d = q.clone().multiply(first.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
      if (angle >= 1e-6) {
        const a = new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(Math.sign(d.w) || 1);
        if (axis) expect(Math.abs(a.dot(axis))).toBeGreaterThan(1 - 1e-9);
        axis ??= a;
        expect(Math.abs(negZOf(wristOf(k).q).dot(a))).toBeLessThan(1e-6);
      }
      if (i > 0) {
        const prev = propOf(wristOf(right[i - 1]!).q);
        expect(deg(prev.angleTo(q)), `keys ${i - 1} to ${i}`).toBeLessThan(25);
      }
    }
    expect(axis).not.toBeNull();
  });

  it('linearly blended as the core blends, cumulative twist about -Z stays under 0.5 degrees (S6)', () => {
    const right = grenade.right;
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
        const pq = propOf(q);
        if (started) {
          const d = last.clone().invert().premultiply(pq);
          const negZ = new THREE.Vector3(0, 0, -1).applyQuaternion(pq);
          sum += 2 * Math.atan2(d.x * negZ.x + d.y * negZ.y + d.z * negZ.z, d.w);
          worst = Math.max(worst, Math.abs(deg(sum)));
        }
        started = true;
        last.copy(pq);
      }
    }
    expect(worst).toBeLessThan(0.5);
  });
});

describe('the grenade scene: frame hook contact, pin pull, and chest prop', () => {
  function fakeApi() {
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
    camera.position.set(0, 1.62, 0);
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
    viewCamera.updateMatrixWorld(true);
    const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const L = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const pin = new THREE.Group();
    pin.position.set(-0.0105, 0.0435, 0);
    const spoon = new THREE.Group();
    const parts = { pin, spoon };
    const fx = { sparks: vi.fn() };
    const char = { rig, root, bones } as unknown as CharacterInstance;
    const enemy = { alive: true, yaw: 0 } as unknown as EnemyInstance;
    const api = {
      ctx: { render: { camera, viewCamera }, fx, gore: {}, viewmodel: {} },
      enemy,
      char,
      body: 'stand',
      lane: new THREE.Vector3(0, 0, -1),
      limb: null,
      point: (pt: 'sternum', out: THREE.Vector3) => victimPoint(char, pt, undefined, out),
      toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
      hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
      prop: () => ({ parts }),
      killNow: vi.fn(),
      explode: vi.fn(),
      reward: vi.fn(),
    } as unknown as SceneApi;
    return { api, R, parts, bones, camera, char };
  }

  it('seats the grenade centre onto sternum + VEST_OFF at STUFF and STUFF + 0.01', () => {
    const f = fakeApi();
    grenade.hooks!.begin!(f.api);
    expect(stuffWeight(STUFF)).toBe(1);
    expect(stuffWeight(STUFF + 0.01)).toBe(1);
    f.R.position.set(0.1, -0.1, -0.4);
    f.R.quaternion.identity();
    grenade.hooks!.frame!(f.api, STUFF + 0.01, 1 / 60);
    const placedOrigin = originOf({ p: f.R.position, q: f.R.quaternion });
    const wantOrigin = f.api.toView(victimPoint(f.char, 'sternum', VEST_OFF, new THREE.Vector3()), new THREE.Vector3());
    expect(placedOrigin.distanceTo(wantOrigin)).toBeLessThan(0.001);
    // And the `hold` socket (wrist position) sits within 1 cm of `sternum + VEST_HOLD_OFF`.
    const wantHold = f.api.toView(victimPoint(f.char, 'sternum', VEST_HOLD_OFF, new THREE.Vector3()), new THREE.Vector3());
    expect(f.R.position.distanceTo(wantHold)).toBeLessThan(0.01);
    grenade.hooks!.end!(f.api, false);
  });

  it('pulls the pin left after 0.45 s, opens the spoon, attaches chest grenade and cleans it up on end', () => {
    const f = fakeApi();
    grenade.hooks!.begin!(f.api);
    const pinX0 = f.parts.pin.position.x;
    grenade.hooks!.frame!(f.api, PIN + 0.03, 1 / 60);
    expect(f.parts.pin.position.x).toBeLessThan(pinX0 - 0.05);
    expect(f.parts.pin.visible).toBe(true);
    grenade.hooks!.frame!(f.api, STUFF + 0.04, 1 / 60);
    expect(f.parts.pin.visible).toBe(false);
    expect(f.parts.spoon.rotation.x).toBeLessThan(-0.1);
    expect(f.bones[HB.chest]!.children.some(c => c.name === 'execStuckGrenade')).toBe(true);
    grenade.hooks!.end!(f.api, false);
    expect(f.bones[HB.chest]!.children.some(c => c.name === 'execStuckGrenade')).toBe(false);
  });
});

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
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(),
    setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(),
    hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

/** Real Outpost + EnemyManager + Executions with observable combat/gore/viewmodel stand-ins. */
function game(opts: { blockedLane?: boolean; killInBlast?: boolean } = {}) {
  const knocked: CharacterInstance[] = [];
  const flings: { char: CharacterInstance; impulse: THREE.Vector3 }[] = [];
  const blasts: { at: THREE.Vector3; spec: ExplosionSpec; t: number }[] = [];
  const kicks: { move: string; seconds: number; t: number }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null),
    knockdown: vi.fn((c: CharacterInstance) => { knocked.push(c); return true; }),
    downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(),
    collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false,
    fling: vi.fn((c: CharacterInstance, imp: THREE.Vector3) => { flings.push({ char: c, impulse: imp.clone() }); return true; }),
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
    overlapCapsule: () => false,
    sweepCapsule: () => (opts.blockedLane ? { distance: 0.5, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1) } : null),
    radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  (ctx as { camera: unknown }).camera = new Proxy({}, {
    get: (_t, name) => (...a: number[]) => { log.push({ what: `camera.${String(name)}(${a.join(',')})`, t: ctx.time.playerElapsed - started }); },
  });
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
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'explosive' });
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
  const weapons = { current: 'smg', grenades: 3, setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { weapons: unknown }).weapons = weapons;
  (ctx as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w),
    kick: (move: string, seconds: number) => { kicks.push({ move, seconds, t: ctx.time.playerElapsed - started }); },
  };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  (ctx as { enemies: unknown }).enemies = manager;
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  (ctx as { combat: unknown }).combat = {
    explode: (at: THREE.Vector3, spec: ExplosionSpec) => {
      blasts.push({ at: at.clone(), spec: { ...spec }, t: ctx.time.playerElapsed - started });
      // Real Combat.explode requests a freeze-frame; core `api.explode` holds it off the clock.
      ctx.time.hitStop(0.052);
      // Real Combat.blastPlayer respects selfDamage: 0 even at 1 m.
      const distPlayer = player.position.distanceTo(at);
      if (distPlayer <= spec.radius && (spec.selfDamage ?? 1) > 0) {
        player.takeDamage({ amount: spec.damage * (spec.selfDamage ?? 1) });
      }
      if (opts.killInBlast !== false) {
        for (const m of o.soldiers) {
          if (!m.e.alive) continue;
          if (m.e.position.distanceTo(at) <= spec.radius) {
            o.killOutright(m.e as Enemy, {
              amount: spec.damage,
              type: 'explosive',
              point: at.clone(),
              dir: new THREE.Vector3(0, 0.5, -0.86),
              force: 120,
              source: spec.source,
              region: 'chest',
              gib: true,
            });
          }
        }
      }
    },
  };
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
  const man = (surrendered: boolean, pos = new THREE.Vector3(0, 0, 4)) => {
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
    return x.startOn(s, 'grenade');
  };
  return { ctx, manager, o, x, player, weapons, hands, log, knocked, flings, blasts, kicks, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the grenade scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneel' : 'stand'}: kicked alive at 0.80 s along lane, free at 1.10 s, blast at 2.05 s kills & gibs, 0 player damage, no hit-stop, grenade count unchanged (G1, G3, G4, G5, S12, S16, S17)`, () => {
      const g = game();
      const s = g.man(surrendered);
      // Place a squad of friends 10 m behind him to test lane aiming and squad splash.
      const friends = g.o.muster(2, new THREE.Vector3(0, 0, -6));
      g.o.enlistInto(friends, 'trooper', new THREE.Vector3(-1, 0, -6));
      g.o.enlistInto(friends, 'trooper', new THREE.Vector3(1, 0, -6));
      g.run(0.2);

      const kills: { t: number; k: KillEvent }[] = [];
      const execKills: number[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:kill', () => execKills.push(g.now()));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });

      const grenadesBefore = g.weapons.grenades;
      const soldierGrenadesBefore = s.grenades;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('grenade');

      // Run up to right after the kick (0.85 s): victim kicked ALIVE, reward already paid, player still parked.
      for (let i = 0; i < Math.round(0.85 * 60); i++) {
        g.player.takeDamage({ amount: 15 });
        g.frame();
      }
      expect(s.e.alive).toBe(true);
      expect(g.kicks.length).toBe(1);
      expect(g.kicks[0]!.move).toBe('kick');
      expect(g.kicks[0]!.seconds).toBeCloseTo(0.28, 6);
      expect(g.kicks[0]!.t).toBeGreaterThanOrEqual(KICK_START - 1e-6);
      expect(g.knocked).toContain(s.e.char);
      expect(g.flings.length).toBe(1);
      const mass = rigInfo(s.e.char.rig).mass;
      const imp = g.flings[0]!.impulse;
      expect(Math.hypot(imp.x, imp.z) / mass).toBeCloseTo(KICK_SPEED, 4);
      expect(imp.y / mass).toBeCloseTo(KICK_UP, 4);
      expect(imp.z).toBeLessThan(0); // toward his friends in -Z
      // Reward paid at the kick (40 HP, 20 armour -> 67 HP, 53 armour).
      expect(g.player.health).toBe(67);
      expect(g.player.armor).toBe(53);

      // Run to 1.20 s: player free at 1.10 s, victim STILL alive in the tail.
      for (let i = 0; i < Math.round(0.35 * 60); i++) {
        g.player.takeDamage({ amount: 15 });
        g.frame();
      }
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(1.1 - 1e-6);
      expect(ends[0]!).toBeLessThan(1.1 + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
      expect(s.e.alive).toBe(true);

      // Move player 1 m from the victim before the blast (G5: blast must never hurt the player even at 1 m).
      g.player.position.copy(s.e.position).add(new THREE.Vector3(0, 0, 1));
      g.player.grace = 0;

      // Run past the blast at 2.05 s and tail retirement at 2.15 s.
      for (let i = 0; i < Math.round(1.1 * 60); i++) {
        g.frame();
        expect(g.ctx.time.scale).toBe(1);
      }
      // Confirm no hit-stop or slow-mo was queued on the clock by the blast.
      g.ctx.time.tick(1 / 60);
      expect(g.ctx.time.scale).toBe(1);

      // Blast fired once at 2.05 s with exact radius, damage, source, and zero selfDamage/playerPush.
      expect(g.blasts.length).toBe(1);
      expect(g.blasts[0]!.t).toBeGreaterThanOrEqual(BLAST - 1e-6);
      expect(g.blasts[0]!.t).toBeLessThan(BLAST + 1 / 60 + 1e-6);
      expect(g.blasts[0]!.spec.radius).toBe(BLAST_RADIUS);
      expect(g.blasts[0]!.spec.damage).toBe(BLAST_DAMAGE);
      expect(g.blasts[0]!.spec.source).toBe('execute_grenade');
      expect(g.blasts[0]!.spec.selfDamage).toBe(0);
      expect(g.blasts[0]!.spec.playerPush).toBe(0);

      // Victim killed & gibbed once; player took zero damage; nobody's grenade count changed (G1, G4, G5).
      expect(s.e.alive).toBe(false);
      expect(kills.filter(k => k.k.enemy === s.e).length).toBe(1);
      expect(kills.find(k => k.k.enemy === s.e)!.k.damage.gib).toBe(true);
      expect(execKills.length).toBe(1);
      expect(hurt).toBe(0);
      expect(g.weapons.grenades).toBe(grenadesBefore);
      expect(s.grenades).toBe(soldierGrenadesBefore);
      expect(s.executing).toBeNull();
    });
  }

  it('when the kick lane is blocked, grenade is not picked (G2)', () => {
    const g = game({ blockedLane: true });
    const s = g.man(false);
    g.run(0.2);
    expect(g.start(s)).toBe(true);
    // Refused because lane is blocked: falls back to another allowed scene (pistol), never grenade.
    expect(g.x.metrics.id).not.toBe('grenade');
  });

  it('if the victim is shot dead in mid-air before 2.05 s, counted once and the blast still goes off (G4)', () => {
    const g = game();
    const s = g.man(false);
    g.run(0.2);
    let execKills = 0;
    let enemyKills = 0;
    g.ctx.events.on('execution:kill', () => { execKills++; });
    g.ctx.events.on('enemy:killed', k => { if (k.enemy === s.e) enemyKills++; });
    expect(g.start(s)).toBe(true);
    // Player finishes scene and is free at 1.10 s; damageFilter is cleared so player can shoot him in the air.
    g.run(1.25);
    expect(s.e.alive).toBe(true);
    const shot: DamageInfo = {
      amount: 999, type: 'bullet', point: s.e.center.clone(), dir: new THREE.Vector3(0, 0, -1),
      force: 20, source: 'smg', region: 'chest',
    };
    g.manager.applyDamage(s.e as Enemy, shot);
    expect(s.e.alive).toBe(false);
    expect(enemyKills).toBe(1);
    expect(execKills).toBe(1);
    // Run past 2.05 s: the grenade still explodes to splash friends, and kill count stays 1.
    g.run(1.0);
    expect(g.blasts.length).toBe(1);
    expect(enemyKills).toBe(1);
    expect(execKills).toBe(1);
  });

  it('guarantees kill and gib at 2.05 s even if combat.explode leaves a high-armour victim alive (G4)', () => {
    const g = game({ killInBlast: false });
    const s = g.man(false);
    g.run(0.2);
    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', k => kills.push(k));
    expect(g.start(s)).toBe(true);
    g.run(2.3);
    expect(g.blasts.length).toBe(1);
    expect(s.e.alive).toBe(false);
    expect(kills.length).toBe(1);
    expect(kills[0]!.damage.gib).toBe(true);
    expect(kills[0]!.damage.source).toBe('execute_grenade');
  });

  it('overlapping grenade tails: each man dies once, each chest prop cleaned up, no cross-talk', () => {
    const g = game();
    const a = g.man(false, new THREE.Vector3(0, 0, 4));
    const b = g.man(false, new THREE.Vector3(0, 0, 4));
    g.run(0.2);
    let execKills = 0;
    g.ctx.events.on('execution:kill', () => { execKills++; });
    expect(g.start(a)).toBe(true);
    g.run(1.2);
    expect(a.e.alive).toBe(true);
    expect(g.start(b)).toBe(true);
    g.run(2.4);
    expect(a.e.alive).toBe(false);
    expect(b.e.alive).toBe(false);
    expect(execKills).toBe(2);
    expect(g.blasts.length).toBe(2);
    expect(a.executing).toBeNull();
    expect(b.executing).toBeNull();
    expect(a.e.char.bones[HB.chest]!.children.some(c => c.name === 'execStuckGrenade')).toBe(false);
    expect(b.e.char.bones[HB.chest]!.children.some(c => c.name === 'execStuckGrenade')).toBe(false);
  });

  it('detonates at last known chest spot (not on a reinforcement) if victim is gibbed and char is recycled before 2.05 s', () => {
    const g = game();
    const victim = g.man(false, new THREE.Vector3(0, 0, 4));
    g.run(0.2);
    expect(g.start(victim)).toBe(true);
    // Run past player freedom (1.10 s) so grenade is stuck in chest and victim has been kicked.
    g.run(1.25);
    expect(victim.e.alive).toBe(true);
    // Move victim's character to a distinct mid-air spot and step once so grenade.ts caches it.
    victim.e.char.root.position.set(2, 1.5, -5);
    victim.e.char.root.updateMatrixWorld(true);
    g.run(1 / 30);

    // Kill and gib the victim mid-air, releasing his CharacterInstance, then recycle that exact char to a far reinforcement.
    const shot: DamageInfo = {
      amount: 999, type: 'explosive', point: victim.e.center.clone(), dir: new THREE.Vector3(0, 0, -1),
      force: 120, source: 'rocket', region: 'chest', gib: true,
    };
    (victim.e.char as unknown as { live: boolean }).live = false;
    g.manager.applyDamage(victim.e as Enemy, shot);
    expect(victim.e.alive).toBe(false);

    // Reinforcement spawns far away reusing the exact same CharacterInstance.
    const squad = g.o.muster(1, new THREE.Vector3(40, 0, -40));
    const reinf = g.o.soldierOf(g.o.enlistInto(squad, 'trooper', new THREE.Vector3(40, 0, -40))!)!;
    (reinf.e as { char: CharacterInstance }).char = victim.e.char;
    (victim.e.char as unknown as { live: boolean }).live = true;
    victim.e.char.root.position.set(40, 0, -40);
    victim.e.char.root.updateMatrixWorld(true);

    // Step past 2.05 s: blast must land at the victim's cached pre-gib spot (~(2, *, -5)), never on the reinforcement at (40, *, -40).
    g.run(1.0);
    expect(g.blasts.length).toBe(1);
    const at = g.blasts[0]!.at;
    expect(at.x).toBeCloseTo(2, 0);
    expect(at.z).toBeCloseTo(-5, 0);
    expect(at.distanceTo(new THREE.Vector3(40, 1, -40))).toBeGreaterThan(20);
    expect(reinf.e.alive).toBe(true);
    expect(victim.e.char.bones[HB.chest]!.children.some(c => c.name === 'execStuckGrenade')).toBe(false);
  });

  it('chained barrel world:explosion from execute_grenade deals zero player damage and zero push, while normal barrels still hurt', async () => {
    const r = await makeRange();
    const launches: THREE.Vector3[] = [];
      r.player.launch = (v?: THREE.Vector3) => { if (v) launches.push(v.clone()); };
      r.player.position.set(0, 0, 0);
      r.player.eye.set(0, 1.6, 0);

      // Barrel detonated by an execution grenade right next to the player.
      r.ctx.events.emit('world:explosion', {
        position: new THREE.Vector3(0, 0.8, -1.5),
        radius: 6,
        damage: 140,
        kind: 'barrel',
        source: 'execute_grenade',
      });
      r.run(0.05);
      expect(r.player.damage.length).toBe(0);
      expect(launches.length).toBe(0);

      // Subsequent normal barrel explosion must still damage and push the player (worldBlast scratch reset cleanly).
      r.ctx.events.emit('world:explosion', {
        position: new THREE.Vector3(0, 0.8, -1.5),
        radius: 6,
        damage: 140,
        kind: 'barrel',
        source: 'smg',
      });
      r.run(0.05);
      expect(r.player.damage.length).toBe(1);
      expect(r.player.damage[0]!.amount).toBeGreaterThan(0);
      expect(launches.length).toBe(1);
  });
});

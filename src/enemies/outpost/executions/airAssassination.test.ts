import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, RayHit } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { makeCtx } from '../../../sandbox/harness';
import { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import { enlist, type Soldier } from '../soldier';
import { armCheck } from './armCheck';
import { Executions, isSound } from './index';
import { AirFall, CATCH, IMPACT } from './air';
import { SCENES, sceneById } from './registry';
import { checkScene } from './scene';

const { stand } = vi.hoisted(() => ({
  stand: (name: string) => async () => {
    const { noop: stub } = await import('../../../core/stubs');
    return { [name]: class { constructor() { return stub(name); } } };
  },
}));
vi.mock('../../../progression/callins/manager', stand('CallInManager'));
vi.mock('../../../progression/pickups/pickups', stand('Pickups'));
vi.mock('../../../progression/pickups/pods', stand('DropPods'));
vi.mock('../../../progression/frost', stand('FrostNova'));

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

function makeHarness(weapon: string = 'smg') {
  const ctx = makeCtx() as unknown as Ctx;
  const pressedKeys = new Set<string>();
  const dropKills: { kind: string; fall: number; targetUid: number }[] = [];
  const killDamages: DamageInfo[] = [];

  ctx.events.on('player:dropkill', e => {
    dropKills.push({ kind: e.kind, fall: e.fall, targetUid: e.targetUid });
  });

  const player = {
    position: new THREE.Vector3(0, 1.5, 0.7),
    eye: new THREE.Vector3(0, 3.12, 0.7),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    yaw: 0,
    pitch: -0.4,
    health: 60,
    maxHealth: 100,
    armor: 20,
    armorCap: 200,
    alive: true,
    state: 'air',
    parked: false,
    grace: 0,
    grounded: false,
    sliding: false,
    wallRunning: false,
    speed: 0,
    crouched: false,
    airAssassinateExec: null as ((opts: unknown) => boolean) | null,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); player.eye.copy(at); player.eye.y += 1.62; },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
  };
  (ctx as { player: unknown }).player = player;

  (ctx as { input: unknown }).input = {
    pressed: (action: string) => pressedKeys.has(action),
    isDown: (action: string) => pressedKeys.has(action),
  };

  const weapons = {
    current: weapon,
    fitted: new Set<string>(),
    katanaDrawn: false,
    setHolstered: vi.fn(),
    meleeHold: null as unknown,
    instinctExec: null as unknown,
  };
  (ctx as { weapons: unknown }).weapons = weapons;

  (ctx as { physics: unknown }).physics = {
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, _max: number, _mask: number, out: RayHit) => {
      if (d.y < -0.5) {
        out.distance = o.y;
        out.point.set(o.x, 0, o.z);
        out.normal.set(0, 1, 0);
        out.surface = 'concrete';
        out.collider = null;
        return true;
      }
      return false;
    },
    overlapCapsule: () => false,
    sweepCapsule: () => null,
  };

  const propModel = () => ({
    root: new THREE.Group(),
    sockets: { tip: new THREE.Object3D(), guard: new THREE.Object3D(), gripR: new THREE.Object3D(), gripL: new THREE.Object3D() },
    parts: {},
    glows: {},
  });
  const propsMap: Record<string, ReturnType<typeof propModel>> = {
    pistol: propModel(),
    knife: propModel(),
    grenade: propModel(),
    katana: propModel(),
    claymore: propModel(),
    sheath: propModel(),
  };
  const shownProps = new Set<string>();
  const execHands = {
    L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), shown: false },
    R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), shown: false },
    endL: new THREE.Vector3(0, -10, 0),
    endR: new THREE.Vector3(0, -10, 0),
    own: vi.fn((_on: boolean) => shownProps.clear()),
    solve: vi.fn(),
    setHand: vi.fn(),
    setProp: vi.fn((id: string, _hand: string, show: boolean) => {
      if (show) shownProps.add(id);
      else shownProps.delete(id);
    }),
    propShown: (id: string) => shownProps.has(id),
    prop: (id: string) => propsMap[id]!,
    arm: () => ({ bones: [new THREE.Bone(), new THREE.Bone(), new THREE.Bone(), new THREE.Bone()] }),
    setBladeProp: vi.fn(),
    setKatana: vi.fn(),
    clipBlade: vi.fn(),
    trail: vi.fn(),
    bladeBlood: vi.fn(),
    beam: vi.fn(),
    slideOnEnds: vi.fn(),
    gripTarget: vi.fn(() => true),
  };
  (ctx as { viewmodel: unknown }).viewmodel = {
    holster: vi.fn(),
    execHands,
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
  };

  const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 100);
  const viewCam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 100);
  (ctx as { render: unknown }).render = {
    camera: cam,
    viewCamera: viewCam,
    beforeDraw: new Set<() => void>(),
    setViewOccluder: vi.fn(),
    warmViewOccluder: vi.fn(),
  };
  (ctx as { hud: unknown }).hud = {
    feed: vi.fn(),
    follow: vi.fn(() => () => {}),
    hold: vi.fn(),
    marker: vi.fn(() => () => {}),
    callout: vi.fn(),
    seat: vi.fn(),
  };

  const manager = new EnemyManager(ctx);
  (ctx as { enemies: unknown }).enemies = manager;
  const soldiers: Soldier[] = [];
  const dropVelocity = new THREE.Vector3();
  const outpost = {
    soldiers,
    comms: { silence: vi.fn() },
    dropped: { fling: (_at: THREE.Vector3, v: THREE.Vector3) => dropVelocity.copy(v) },
    dropWeapon: vi.fn((s: Soldier) => {
      s.weapon = 'none';
      s.droppedAt = new THREE.Vector3();
    }),
    burstPlatesAlong: vi.fn(() => 0),
    burstStabPlates: vi.fn(() => 0),
    killOutright: vi.fn((e: { alive: boolean; uid: number; health: number }, d: DamageInfo) => {
      killDamages.push(d);
      e.health = 0;
      e.alive = false;
      ctx.events.emit('enemy:killed', {
        enemy: e as never,
        damage: d,
        headshot: false,
        gibbed: false,
        sliced: Boolean(d.slicePlaneNormal),
        severedCount: 0,
        playerAirborne: false,
        playerSliding: false,
        playerWallRunning: false,
        playerSpeed: 0,
        distance: 1,
        explosionId: null,
      });
    }),
  } as unknown as Outpost;

  const exec = new Executions({ ctx, manager } as never, outpost);
  exec.init();

  function spawnSoldier(id: EnemyId = 'trooper', overrides: Record<string, unknown> = {}) {
    const char = makeCharacter(id);
    const e = {
      uid: 100 + soldiers.length + 1,
      id,
      alive: true,
      isBoss: false,
      machine: false,
      scriptedNpc: false,
      carried: false,
      pinned: false,
      downed: false,
      physical: false,
      health: 100,
      maxHealth: 100,
      armor: 0,
      position: new THREE.Vector3(0, 0, 0),
      center: new THREE.Vector3(0, 1, 0),
      velocity: new THREE.Vector3(),
      push: new THREE.Vector3(),
      reel: new THREE.Vector3(),
      yaw: 0,
      stagger: 0,
      rising: 0,
      mode: 'flow',
      attack: null,
      damageFilter: null,
      char,
      ...overrides,
    };
    const s = {
      e,
      weapon: 'primary',
      surrendered: false,
      executing: null,
      fake: null,
    } as unknown as Soldier;
    char.root.rotation.y = e.yaw;
    enlist(e as never, s);
    soldiers.push(s);
    return { e, s };
  }

  return { ctx, player, exec, execHands, weapons, outpost, dropVelocity, pressedKeys, dropKills, shownProps, killDamages, spawnSoldier };
}

const scene = sceneById('airTakedown');

describe('aerial tackle', () => {
  it('offers one scene with one fatal beat at ground contact', () => {
    expect(SCENES.filter(s => s.air)).toEqual([scene]);
    expect(scene.bodies).toEqual(['air']);
    expect(scene.weapons).toBeUndefined();
    expect(scene.killAt).toBe(IMPACT);
    expect(checkScene(scene, { has: isSound } as unknown as ReadonlySet<string>)).toEqual([]);
  });

  it('keeps both arms in the starting grip until the shoulder catch', () => {
    const char = makeCharacter('trooper');
    const arms = char.bones.slice(B.upperArmL, B.handR + 1);
    for (const bone of arms) bone.rotation.set(-0.7, 0.15, 0.1);
    const grip = arms.map(bone => bone.quaternion.clone());
    const fall = new AirFall(char, 0, 0);
    for (const t of [CATCH / 2, CATCH]) {
      fall.pose(t);
      arms.forEach((bone, i) => expect(bone.quaternion.angleTo(grip[i]!)).toBeCloseTo(0));
    }
    fall.pose(IMPACT);
    expect(arms[0]!.quaternion.angleTo(grip[0]!)).toBeGreaterThan(0.1);
  });

  for (const type of ['trooper', 'brute', 'warden'] as const) {
    it.each([0, 1.5, -1.5, Math.PI])(`${type}, yaw %f keeps the arms in reach through the pin`, airYaw => {
      const report = armCheck(scene, 'air', { type, airYaw });
      expect(report.over).toEqual([]);
      expect(report.notes).toEqual([]);
      expect(report.rows.some(r => r.sleeve)).toBe(false);
    });

    it.each([0, Math.PI])(`${type}, yaw %f falls continuously from the catch to a horizontal landing`, yaw => {
      const char = makeCharacter(type);
      char.root.rotation.y = yaw;
      const fall = new AirFall(char, 0, yaw);
      const chest = char.bones[B.chest]!;
      const head = char.bones[B.head]!;
      const at = new THREE.Vector3();
      let y = Infinity;
      for (let i = 0; i <= 30; i++) {
        fall.pose(CATCH + (IMPACT - CATCH) * i / 30);
        const next = chest.getWorldPosition(at).y;
        expect(next).toBeLessThan(y);
        if (!i) expect(next).toBeGreaterThan(1);
        y = next;
      }
      expect(y).toBeCloseTo(char.rig.bones[B.chest]!.hit!.radius + 0.018);
      expect(head.getWorldPosition(at).z).toBeLessThan(-0.42);
      expect(head.getWorldPosition(at).y).toBeLessThan(0.35);
      // Face up when coming head on, face down when caught from behind.
      expect(chest.getWorldDirection(at).y * Math.cos(yaw)).toBeGreaterThan(0.99);
    });
  }
});

function step(h: ReturnType<typeof makeHarness>, dt: number) {
  h.ctx.time.playerDt = dt;
  h.ctx.time.playerElapsed += dt;
  h.exec.update();
}

describe('Executions.beginAirAssassinate', () => {
  it.each([
    { weapon: 'smg', yaw: 0, fps: 60 },
    { weapon: 'sword', yaw: Math.PI, fps: 30 },
    { weapon: 'greatsword', yaw: 1.2, fps: 144 },
  ])('$weapon at $fps fps lands on the soldier, kills once and releases', ({ weapon, yaw, fps }) => {
    const h = makeHarness(weapon);
    const { e } = h.spawnSoldier('trooper', { yaw });
    const onKill = vi.fn();
    const wound = vi.fn<Ctx['gore']['wound']>(() => false);
    (h.ctx as { gore: unknown }).gore = { wound };
    const kind = weapon === 'smg' ? 'slam' : 'blade';
    h.player.yaw = -0.45;
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind, fall: 5, onKill })).toBe(true);
    expect(h.exec.metrics.id).toBe('airTakedown');
    expect(h.shownProps).toEqual(new Set(['knife']));
    for (let i = 1; i <= Math.ceil(scene.length * fps) + 1; i++) {
      const alive = e.alive;
      step(h, 1 / fps);
      if (i / fps < IMPACT) {
        expect(e.alive).toBe(true);
        expect(h.dropKills).toHaveLength(0);
        expect(h.outpost.burstPlatesAlong).not.toHaveBeenCalled();
        expect(wound).not.toHaveBeenCalled();
      }
      if (alive && !e.alive) {
        expect(i).toBe(Math.ceil(IMPACT * fps));
        expect(h.player.position.distanceTo(e.position)).toBeLessThan(0.01);
        expect(h.player.pitch).toBeLessThan(-1);
        expect(e.yaw).toBeCloseTo(yaw);
        const chest = e.char.bones[B.chest]!.getWorldPosition(new THREE.Vector3());
        expect(chest.y).toBeLessThan(0.23);
      }
    }
    expect(h.outpost.burstPlatesAlong).toHaveBeenCalledTimes(1);
    expect(wound).toHaveBeenCalledTimes(1);
    const mark = wound.mock.calls[0]![1];
    const [, start, end] = vi.mocked(h.outpost.burstPlatesAlong).mock.calls[0]!;
    expect(mark).toMatchObject({ bone: B.chest, stab: { blade: 'knife', through: false } });
    expect(mark.stab!.edge!.dot(mark.dir)).toBeCloseTo(0);
    expect(new THREE.Line3(start, end).closestPointToPoint(mark.point, true, new THREE.Vector3()).distanceTo(mark.point)).toBeLessThan(1e-5);
    expect(end.distanceTo(mark.point)).toBeCloseTo(0.16);
    expect(h.killDamages).toHaveLength(1);
    const hit = h.killDamages[0]!;
    expect(hit).toMatchObject({ type: 'slash', region: 'chest', source: 'execute_airTakedown' });
    expect(hit.gib || hit.headBurst || hit.vaporize || hit.slicePlaneNormal).toBeFalsy();
    expect(onKill).toHaveBeenCalledTimes(1);
    expect(h.dropKills).toEqual([{ kind, targetUid: e.uid, fall: 5 }]);
    expect(h.player.parked).toBe(false);
    expect(h.player.position.y).toBeCloseTo(e.position.y);
    expect(h.player.yaw).toBeCloseTo(-0.45);
    expect(h.shownProps.size).toBe(0);
  });

  it('swaps the held models on takeover and redraw, and drops the soldier’s gun at the grab', () => {
    const h = makeHarness('knife');
    const { e, s } = h.spawnSoldier();
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind: 'blade', fall: 5, onKill: vi.fn() })).toBe(true);
    expect(h.ctx.viewmodel.holster).toHaveBeenCalledWith(0);
    expect(h.shownProps).toEqual(new Set(['knife']));
    step(h, CATCH - 0.005);
    expect(h.outpost.dropWeapon).not.toHaveBeenCalled();
    step(h, 0.01);
    expect(h.outpost.dropWeapon).toHaveBeenCalledWith(s, false);
    expect(h.dropVelocity.y).toBeLessThan(0);

    while (h.ctx.time.playerElapsed + 1 / 60 < scene.drawAt) step(h, 1 / 60);
    expect(h.execHands.own.mock.calls).toEqual([[true]]);
    expect(h.weapons.setHolstered.mock.calls).toEqual([[true]]);
    step(h, 1 / 60);
    expect(h.exec.active).toBe(true);
    expect(h.shownProps.size).toBe(0);
    expect(h.execHands.own.mock.invocationCallOrder[1]).toBeLessThan(h.weapons.setHolstered.mock.invocationCallOrder[1]!);
    while (h.ctx.time.playerElapsed < scene.length) step(h, 1 / 60);
    expect(h.execHands.own.mock.calls).toEqual([[true], [false]]);
    expect(h.weapons.setHolstered.mock.calls).toEqual([[true], [false]]);
    expect(h.outpost.dropWeapon).toHaveBeenCalledTimes(1);
  });

  it('allows dash to interrupt recovery once the body hits the floor', () => {
    const h = makeHarness();
    const { e } = h.spawnSoldier();
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind: 'slam', fall: 5, onKill: vi.fn() })).toBe(true);
    h.pressedKeys.add('dash');
    for (let i = 0; i < 24; i++) step(h, 1 / 60);
    expect(h.exec.active).toBe(true);
    expect(e.alive).toBe(true);
    step(h, 1 / 60);
    expect(h.exec.active).toBe(false);
    expect(h.player.parked).toBe(false);
    expect(h.shownProps.size).toBe(0);
    expect(h.execHands.own.mock.calls).toEqual([[true], [false]]);
    expect(h.weapons.setHolstered.mock.calls).toEqual([[true], [false]]);
    expect(h.dropKills).toHaveLength(1);
  });

  it('leaves the player in control if the path above the target crosses cover', () => {
    const h = makeHarness();
    const { e } = h.spawnSoldier();
    // A lip under the first half of the glide blocks the diagonal descent.
    vi.spyOn(h.ctx.physics, 'sweepCapsule').mockImplementation((_from, _radius, _half, delta) =>
      delta.y < 0 && delta.z < 0 ? { fraction: 0.5 } as never : null);
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind: 'slam', fall: 4, onKill: vi.fn() })).toBe(false);
    expect(h.player.parked).toBe(false);
    expect(h.dropKills).toHaveLength(0);
  });

  it('leaves bosses, machines, pinned soldiers and multiplayer to the instant fallback', () => {
    const h = makeHarness('sword');

    const boss = h.spawnSoldier('trooper', { isBoss: true });
    expect(h.exec.beginAirAssassinate({ enemy: boss.e as never, kind: 'blade', fall: 4, onKill: vi.fn() })).toBe(false);

    const mech = h.spawnSoldier('trooper', { machine: true });
    expect(h.exec.beginAirAssassinate({ enemy: mech.e as never, kind: 'blade', fall: 4, onKill: vi.fn() })).toBe(false);

    const pinned = h.spawnSoldier('trooper', { pinned: true });
    expect(h.exec.beginAirAssassinate({ enemy: pinned.e as never, kind: 'blade', fall: 4, onKill: vi.fn() })).toBe(false);

    const normal = h.spawnSoldier('trooper');
    const network = h.ctx as unknown as { coop?: unknown; pvp?: unknown };
    network.pvp = { active: true };
    expect(h.exec.beginAirAssassinate({ enemy: normal.e as never, kind: 'blade', fall: 4, onKill: vi.fn() })).toBe(false);
    network.pvp = undefined;
    network.coop = { world: {} };
    expect(h.exec.beginAirAssassinate({ enemy: normal.e as never, kind: 'blade', fall: 4, onKill: vi.fn() })).toBe(false);
  });
});

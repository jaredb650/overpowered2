import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import type { CharacterInstance, Ctx, DamageInfo, RayHit } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { makeCtx } from '../../../sandbox/harness';
import { EnemyManager } from '../../EnemyManager';
import type { Outpost } from '../index';
import { enlist, type Soldier } from '../soldier';
import { armCheck } from './armCheck';
import { Executions, isSound } from './index';
import { sceneById } from './registry';
import { AIR_IDS, checkScene, type ExecId } from './scene';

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

const BARE_AIR_IDS: readonly ExecId[] = ['airSkullCrush', 'airNeckSnap', 'airElbowDrop'];
const SWORD_AIR_IDS: readonly ExecId[] = ['airBladePlunge', 'airBladeCleave', 'airBladeBehead'];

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
  const bladeProps: string[] = [];
  const killDamages: DamageInfo[] = [];
  const snapDrawn = vi.fn();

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
    katanaSheath: { snapDrawn },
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
    own: vi.fn(),
    solve: vi.fn(),
    setHand: vi.fn(),
    setProp: vi.fn((id: string, _hand: string, show: boolean) => {
      if (show) shownProps.add(id);
      else shownProps.delete(id);
    }),
    propShown: (id: string) => shownProps.has(id),
    prop: (id: string) => propsMap[id]!,
    arm: () => ({ bones: [new THREE.Bone(), new THREE.Bone(), new THREE.Bone(), new THREE.Bone()] }),
    setBladeProp: vi.fn((id: string) => { bladeProps.push(id); }),
    setKatana: vi.fn(),
    clipBlade: vi.fn(),
    trail: vi.fn(),
    bladeBlood: vi.fn(),
    beam: vi.fn(),
    slideOnEnds: vi.fn(),
    gripTarget: vi.fn(() => true),
  };
  (ctx as { viewmodel: unknown }).viewmodel = {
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
  const outpost = {
    soldiers,
    comms: { silence: vi.fn() },
    dropWeapon: vi.fn(),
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
    enlist(e as never, s);
    soldiers.push(s);
    return { e, s };
  }

  return { ctx, player, exec, pressedKeys, dropKills, bladeProps, shownProps, killDamages, snapDrawn, spawnSoldier };
}

describe('aerial assassination scenes — contract & arm-check', () => {
  it('registers 6 brisk aerial scenes (3 bare-handed + 3 Katana/Claymore) passing checkScene', () => {
    const sounds = { has: isSound } as unknown as ReadonlySet<string>;
    expect(AIR_IDS).toHaveLength(6);
    for (const id of AIR_IDS) {
      const sc = sceneById(id);
      expect(sc.air).toBe(true);
      expect(sc.bodies).toEqual(['air']);
      expect(sc.framing.air).toBeDefined();
      expect(sc.length).toBeLessThanOrEqual(0.70);
      expect(sc.killAt).toBeLessThanOrEqual(0.25);
      expect(checkScene(sc, sounds), `${id} contract errors`).toEqual([]);
    }
    for (const id of BARE_AIR_IDS) {
      const sc = sceneById(id);
      expect(sc.weapons).toBeUndefined();
    }
    for (const id of SWORD_AIR_IDS) {
      const sc = sceneById(id);
      expect(sc.weapons).toEqual(['sword', 'greatsword']);
    }
  });

  it('all 6 aerial scenes pass real armCheck with 0 warnings and no sleeve on screen (Katana & Claymore)', () => {
    for (const id of AIR_IDS) {
      const sc = sceneById(id);
      const katanaReport = armCheck(sc, 'air', { bladeProp: 'katana' });
      expect.soft(katanaReport.over, `${id} (katana) over limits`).toEqual([]);
      expect(katanaReport.rows.some(r => r.sleeve), `${id} (katana) sleeve`).toBe(false);

      if (SWORD_AIR_IDS.includes(id)) {
        const claymoreReport = armCheck(sc, 'air', { bladeProp: 'claymore' });
        expect.soft(claymoreReport.over, `${id} (claymore) over limits`).toEqual([]);
        expect(claymoreReport.rows.some(r => r.sleeve), `${id} (claymore) sleeve`).toBe(false);
      }
    }
  });
});

describe('Executions.beginAirAssassinate runtime wiring', () => {
  it.each([
    ...BARE_AIR_IDS.map(id => ({ id, weapon: 'smg' })),
    ...SWORD_AIR_IDS.flatMap(id => ['sword', 'greatsword'].map(weapon => ({ id, weapon }))),
  ])('$id with $weapon strikes directly above the soldier, then completes the descent', ({ id, weapon }) => {
    const h = makeHarness(weapon);
    const { e } = h.spawnSoldier('trooper', { yaw: 1.2 });
    const onKill = vi.fn();
    h.exec.force = id;
    h.player.yaw = -0.45;
    const kind = weapon === 'smg' ? 'slam' : 'blade';
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind, weapon, fall: 5, onKill })).toBe(true);
    expect(h.exec.metrics.id).toBe(id);
    if (kind === 'blade') expect(h.shownProps.has(weapon === 'sword' ? 'katana' : 'claymore')).toBe(true);
    h.ctx.time.playerDt = 1 / 60;
    for (let i = 0; i < 45; i++) {
      const alive = e.alive;
      h.ctx.time.playerElapsed += h.ctx.time.playerDt;
      h.exec.update();
      if (alive && !e.alive) {
        expect(h.player.position.x).toBeCloseTo(e.position.x);
        expect(h.player.position.z).toBeCloseTo(e.position.z);
        expect(h.player.position.y - e.position.y).toBeGreaterThan(0.4);
        expect(h.player.pitch).toBeLessThan(-1);
        expect(e.yaw).toBeCloseTo(1.2);
      }
    }
    expect(onKill).toHaveBeenCalledTimes(1);
    expect(h.dropKills).toHaveLength(1);
    expect(h.player.parked).toBe(false);
    expect(h.player.position.y).toBeCloseTo(e.position.y);
    expect(h.player.yaw).toBeCloseTo(-0.45);
    expect(h.shownProps.size).toBe(0);
  });

  it('leaves the player in control if the path above the target crosses cover', () => {
    const h = makeHarness();
    const { e } = h.spawnSoldier();
    vi.spyOn(h.ctx.physics, 'sweepCapsule').mockReturnValue({ fraction: 0.5 } as never);
    expect(h.exec.beginAirAssassinate({ enemy: e as never, kind: 'slam', weapon: 'smg', fall: 4, onKill: vi.fn() })).toBe(false);
    expect(h.player.parked).toBe(false);
    expect(h.dropKills).toHaveLength(0);
  });

  it('picks bare-handed scenes for non-sword weapons, fires onKill + player:dropkill, and supports dash-cancel after kill', () => {
    const h = makeHarness('smg');
    const { e } = h.spawnSoldier('trooper');

    const onKill = vi.fn();
    const started = h.exec.beginAirAssassinate({
      enemy: e as never,
      kind: 'slam',
      weapon: 'smg',
      fall: 5.2,
      onKill,
    });

    expect(started).toBe(true);
    expect(h.exec.active).toBe(true);
    expect(h.player.parked).toBe(true);
    expect(BARE_AIR_IDS).toContain(h.exec.metrics.id);

    // Advance past killAt (0.25 s > 0.21 s max killAt)
    for (let i = 0; i < 16; i++) {
      h.ctx.time.playerDt = 1 / 60;
      h.ctx.time.playerElapsed += 1 / 60;
      h.exec.update();
    }
    expect(e.alive).toBe(false);
    expect(onKill).toHaveBeenCalledTimes(1);
    expect(h.dropKills).toHaveLength(1);
    expect(h.dropKills[0]).toMatchObject({ kind: 'slam', fall: 5.2, targetUid: e.uid });
    expect(h.exec.active).toBe(true);

    // Dash cancels recovery on the first input after contact.
    h.pressedKeys.add('dash');
    h.exec.update();
    expect(h.exec.active).toBe(false);
    expect(h.player.parked).toBe(false);
  });

  it('picks sword scenes for Katana (snap-drawing if sheathed) and Claymore (with claymore prop + instant bisect on cleave)', () => {
    // Katana while sheathed
    const hk = makeHarness('sword');
    const tk = hk.spawnSoldier('trooper');
    const okK = hk.exec.beginAirAssassinate({
      enemy: tk.e as never,
      kind: 'blade',
      weapon: 'sword',
      fall: 4,
      onKill: vi.fn(),
    });
    expect(okK).toBe(true);
    expect(SWORD_AIR_IDS).toContain(hk.exec.metrics.id);
    expect(hk.bladeProps.at(-1)).toBe('katana');
    expect(hk.snapDrawn).toHaveBeenCalledTimes(1);

    // Claymore forced to airBladeCleave -> claymore prop + instant slice
    const hc = makeHarness('greatsword');
    hc.exec.force = 'airBladeCleave';
    const tc = hc.spawnSoldier('trooper');
    const okC = hc.exec.beginAirAssassinate({
      enemy: tc.e as never,
      kind: 'blade',
      weapon: 'greatsword',
      fall: 6,
      onKill: vi.fn(),
    });
    expect(okC).toBe(true);
    expect(hc.exec.metrics.id).toBe('airBladeCleave');
    expect(hc.bladeProps.at(-1)).toBe('claymore');

    for (let i = 0; i < 16; i++) {
      hc.ctx.time.playerDt = 1 / 60;
      hc.ctx.time.playerElapsed += 1 / 60;
      hc.exec.update();
    }
    expect(tc.e.alive).toBe(false);
    expect(hc.killDamages[0]?.sliceOpts?.instant).toBe(true);
  });

  it('leaves bosses, machines, pinned soldiers and multiplayer to the instant fallback', () => {
    const h = makeHarness('sword');

    const boss = h.spawnSoldier('trooper', { isBoss: true });
    expect(h.exec.beginAirAssassinate({ enemy: boss.e as never, kind: 'blade', weapon: 'sword', fall: 4, onKill: vi.fn() })).toBe(false);

    const mech = h.spawnSoldier('trooper', { machine: true });
    expect(h.exec.beginAirAssassinate({ enemy: mech.e as never, kind: 'blade', weapon: 'sword', fall: 4, onKill: vi.fn() })).toBe(false);

    const pinned = h.spawnSoldier('trooper', { pinned: true });
    expect(h.exec.beginAirAssassinate({ enemy: pinned.e as never, kind: 'blade', weapon: 'sword', fall: 4, onKill: vi.fn() })).toBe(false);

    const normal = h.spawnSoldier('trooper');
    const network = h.ctx as unknown as { coop?: unknown; pvp?: unknown };
    network.pvp = { active: true };
    expect(h.exec.beginAirAssassinate({ enemy: normal.e as never, kind: 'blade', weapon: 'sword', fall: 4, onKill: vi.fn() })).toBe(false);
    network.pvp = undefined;
    network.coop = { world: {} };
    expect(h.exec.beginAirAssassinate({ enemy: normal.e as never, kind: 'blade', weapon: 'sword', fall: 4, onKill: vi.fn() })).toBe(false);
  });
});

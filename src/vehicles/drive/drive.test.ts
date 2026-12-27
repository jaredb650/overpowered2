import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../audio/catalog';
import { OUTPOST } from '../../campaign/missions/outpost';
import type { AiWorld } from '../../enemies/aiWorld';
import { Fleet } from '../../enemies/vehicles/models';
import { VEHICLES } from '../../enemies/vehicles/data';
import { Wreck } from '../../enemies/vehicles/wreck';
import { capturedKind, hullFlags, hullHealth, HIJACK_MAP } from './types';
import { VehicleSystem } from '../../enemies/vehicles';
import type { Action, Ctx, RayHit } from '../../core/contracts';
import type { HijackClaim, HijackableVehicle, VehicleRadarTarget } from '../../core/gameplay';
import { Physics } from '../../physics/Physics';
import { ModelMaterials } from '../../progression/modelkit';
import type { SeatRig } from '../seat';
import { DRIVE_VEHICLE_ORDER, DRIVE_VEHICLES } from './data';
import { BADLANDS_MOTOR_POOL, DriveableManager } from './manager';
import { AEGIS_MAIN } from './guns';
import { buildVehicleModel } from './models';
import { createPhysicsState, stepVehiclePhysics } from './physics';
import type { DriveVehicleId, VehicleInput } from './types';
import { DriveableVehicle } from './vehicle';
import { Projectiles } from '../../weapons/Projectiles';
import type { Combat } from '../../weapons/Combat';

function makeMaterials(): ModelMaterials {
  return new ModelMaterials({
    render: {
      materials: {
        patch: <T extends THREE.Material>(m: T): T => m,
      },
    },
  } as unknown as Ctx);
}

function makeDriveHarness() {
  const scene = new THREE.Scene();
  const held = new Set<Action>();
  const justPressed = new Set<Action>();
  const events = new Map<string, ((payload: unknown) => void)[]>();
  const explode = vi.fn();
  const fireRay = vi.fn(() => ({ hitEnemy: false, headshot: false, killed: false, kills: 0, end: new THREE.Vector3(0, 1, 40) }));
  const spawnProjectile = vi.fn();
  const interceptEnemyProjectiles = vi.fn(() => 2);
  const hasIncomingEnemyMissile = vi.fn(() => false);
  const award = vi.fn();
  const feed = vi.fn();
  const follow = vi.fn(() => vi.fn());
  const hold = vi.fn();
  const addAmmo = vi.fn();
  const setHolstered = vi.fn();
  const heal = vi.fn();
  const push = vi.fn();
  const removeCollider = vi.fn();
  const pushWrecks = vi.fn(() => 1);
  const vehicleRam = vi.fn(() => null as { hit: boolean; armored: boolean; killed: boolean; point: THREE.Vector3 } | null);
  const radarTargets: VehicleRadarTarget[] = [];

  let hijackTarget: HijackableVehicle | null = null;
  let hijackClaim: HijackClaim | null = null;

  const mockEnemy = {
    uid: 901,
    id: 'trooper',
    alive: true,
    health: 100,
    maxHealth: 100,
    position: new THREE.Vector3(0, 0, 20),
    center: new THREE.Vector3(0, 1.1, 20),
    velocity: new THREE.Vector3(),
    yaw: 0,
    armor: 0,
    score: 100,
    isBoss: false,
    frozen: 0,
    burning: 0,
    machine: false,
    char: { mesh: new THREE.Group() },
  };
  const applyDamage = vi.fn(() => ({ killed: true, headshot: false, gibbed: false, damage: 240 }));
  const audioPlay = vi.fn();
  const startLoop = vi.fn((_id?: string, _opts?: unknown) => ({ alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() }));
  const enemiesList = [mockEnemy];
  const domElement = { style: { filter: '' } };

  const ctx = {
    render: {
      scene,
      renderer: { domElement },
      highlight: vi.fn(),
      post: { flash: vi.fn() },
    },
    physics: {
      addStaticBox: () => ({ handle: 42, setTranslation: vi.fn(), setRotation: vi.fn() }),
      world: { removeCollider },
      raycast: () => null,
      raycastInto: (_o: THREE.Vector3, dir: THREE.Vector3, _m: number, _mask: number, out: RayHit) => {
        if (dir.y < -0.5) {
          out.point.set(0, 0, 0);
          out.normal.set(0, 1, 0);
          out.distance = 2;
          return true;
        }
        return false;
      },
    },
    world: {
      bounds: new THREE.Box3(new THREE.Vector3(-120, -10, -120), new THREE.Vector3(120, 120, 120)),
      playerSpawns: [{ position: new THREE.Vector3(0, 0, 0), yaw: 0 }],
      nav: { groundHeight: () => 0, nearest: () => false },
      objects: { hazardAt: () => null },
    },
    player: {
      alive: true,
      health: 50,
      maxHealth: 100,
      sensitivity: 0.002,
      lookScale: 1,
      invertY: false,
      grounded: true,
      yaw: 0,
      pitch: 0,
      position: new THREE.Vector3(0, 0, 0),
      eye: new THREE.Vector3(0, 1.7, 0),
      forward: new THREE.Vector3(0, 0, -1),
      interceptor: null,
      park: vi.fn(),
      unpark: vi.fn(),
      carry(p: THREE.Vector3) {
        this.position.copy(p);
      },
      heal,
      push,
    },
    input: {
      frameLook: { x: 0, y: 0 },
      isDown: (a: Action) => held.has(a),
      pressed: (a: Action) => justPressed.has(a),
      consumeWheel: () => 0,
      labelFor: () => 'E',
    },
    camera: {
      setSeat: vi.fn(),
      setZoom: vi.fn(),
      syncSeat: vi.fn(),
      addTrauma: vi.fn(),
    },
    hud: {
      seat: vi.fn(),
      feed,
      floatText: vi.fn(),
      follow,
      hold,
    },
    audio: {
      play: audioPlay,
      startLoop,
    },
    fx: {
      muzzleFlash: vi.fn(),
      smoke: vi.fn(),
      sparks: vi.fn(),
    },
    combat: {
      explode,
      fireRay,
      spawnProjectile,
      interceptEnemyProjectiles,
      hasIncomingEnemyMissile,
    },
    weapons: {
      addAmmo,
      setHolstered,
    },
    progression: {
      award,
    },
    enemies: {
      alive: enemiesList,
      query: (_pos: THREE.Vector3, _r: number, out: unknown[]) => {
        out.length = 0;
        out.push(...enemiesList);
        return out.length;
      },
      applyDamage,
      vehicles: {
        findHijackable: () => hijackTarget,
        hijack: () => hijackClaim,
        paintable: () => 0,
        pushWrecks,
        vehicleRam,
        listTargets: (out: VehicleRadarTarget[]) => {
          out.length = 0;
          out.push(...radarTargets);
          return out.length;
        },
      },
    },
    events: {
      on(ev: string, fn: (payload: unknown) => void) {
        const list = events.get(ev) ?? [];
        list.push(fn);
        events.set(ev, list);
      },
      emit(ev: string, payload: unknown) {
        for (const fn of events.get(ev) ?? []) fn(payload);
      },
    },
  } as unknown as Ctx;

  const seatsState: { seat: unknown } = { seat: null };
  const seats = {
    get seat() {
      return seatsState.seat;
    },
    set seat(v: unknown) {
      seatsState.seat = v;
    },
    get occupied() {
      return seatsState.seat !== null;
    },
    prisoners: new Set<number>(),
    shell: { show: vi.fn(), hide: vi.fn(), update: vi.fn() },
    hud: { open: vi.fn() },
    holdGrade: vi.fn(),
  } as unknown as SeatRig;

  return {
    ctx,
    seats,
    materials: makeMaterials(),
    held,
    justPressed,
    explode,
    fireRay,
    spawnProjectile,
    interceptEnemyProjectiles,
    hasIncomingEnemyMissile,
    award,
    feed,
    follow,
    hold,
    addAmmo,
    setHolstered,
    heal,
    push,
    applyDamage,
    mockEnemy,
    enemiesList,
    audioPlay,
    startLoop,
    removeCollider,
    pushWrecks,
    vehicleRam,
    radarTargets,
    domElement,
    setHijack(target: HijackableVehicle | null, claim: HijackClaim | null) {
      hijackTarget = target;
      hijackClaim = claim;
    },
  };
}

function emptyInput(): VehicleInput {
  return {
    throttle: 0,
    steer: 0,
    climb: 0,
    boost: false,
    handbrake: false,
    firePrimary: false,
    fireSecondary: false,
    specialPressed: false,
    reloadPressed: false,
    cameraTogglePressed: false,
    lookX: 0,
    lookY: 0,
  };
}

describe('vehicle handoff and hull damage', () => {
  function setup() {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    const fleet = new VehicleSystem({ ctx: h.ctx, enemies: h.ctx.enemies } as AiWorld);
    Object.assign(h.ctx.enemies, { vehicles: fleet });
    Object.assign(h.ctx.progression, { driveables: mgr });
    Object.assign(h.ctx, { time: { elapsed: 12 } });
    return { ...h, mgr, fleet };
  }

  it.each(['truck', 'tank', 'humvee'] as const)('keeps the %s hull, consumes queued seats once and ejects its crew', kind => {
    const { ctx, materials, mgr, fleet } = setup();
    const crew = kind === 'truck' ? ['trooper', 'trooper', 'gunner', 'trooper'] as const : [];
    const knockdown = vi.fn(() => true);
    const enlist = vi.fn();
    Object.assign(ctx, { campaign: { enlist } });
    Object.assign(fleet, { materials, fleet: new Fleet(materials, ctx.render.scene) });
    Object.assign(ctx.enemies, {
      queued: crew.length, knockdown,
      spawn: (id: string, at: THREE.Vector3) => ({
        id, position: at.clone(), alive: true, velocity: new THREE.Vector3(), def: { attacks: [{}] },
      }),
    });
    const v = fleet.spawnGround(kind, { x: 0, y: 0, z: 0, crew, crewTag: 'reinforcements', route: [], tag: null,
      stationary: true, silentSpawn: true, holdYaw: 0, holds: false, parked: false, waveQueued: true });
    v.health = v.def.health * 0.2;
    v.drive.speed = 9;
    const vehicle = mgr.performHijack(v.uid, true)!;
    expect(vehicle.model.root).toBe(v.modelRoot);
    expect(vehicle.captured).toBe(kind);
    expect(vehicle.velocity.z).toBeCloseTo(9);
    expect(vehicle.health).toBe(Math.round(vehicle.def.maxHealth * 0.2));
    expect(fleet.hijack(v.uid)).toBeNull();
    expect(v.crewAboard).toBe(0);
    expect(fleet.manager.queued).toBe(0);
    expect(enlist).toHaveBeenCalledTimes(crew.length);
    expect(knockdown).toHaveBeenCalledTimes(kind === 'tank' ? 3 : crew.length + 2);
    mgr.clear();
  });

  it('holds the exact captured gunship out of the AI pool until its player vehicle is disposed', () => {
    const { ctx, materials, mgr, fleet } = setup();
    Object.assign(fleet, { materials });
    const rig = fleet.rig();
    rig.frame.fly(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, 0, 1), 0.27);
    rig.frame.update(0.4);
    const airframe = fleet.borrowGunship(rig);
    fleet.chopperGone(undefined, rig);
    const phase = airframe.rotorMain.rotation.y;
    const v = mgr.completeHijack('chopper', new THREE.Vector3(0, 10, 0), 0, new THREE.Vector3(), 0.6, true, { airframe })!;
    expect(airframe.root.parent).toBe(v.model.body);
    expect(v.model.rotorMain).toBe(airframe.rotorMain);
    expect(v.phys.rotorAngle).toBeCloseTo(phase);
    expect(v.phys.roll).toBeCloseTo(0.27);
    expect(fleet.rig()).not.toBe(rig);
    mgr.clear();
    expect(airframe.root.parent).toBe(ctx.render.scene);
    expect(fleet.rig()).toBe(rig);
  });

  it('round trips all captured chassis and remaining health without changing the physics flags', () => {
    for (const kind of Object.keys(HIJACK_MAP) as (keyof typeof HIJACK_MAP)[]) {
      const flags = hullFlags(kind, 0.178) | 255;
      expect(capturedKind(HIJACK_MAP[kind], flags)).toBe(kind);
      expect(hullHealth(flags)).toBeCloseTo(0.178);
      expect(flags & 255).toBe(255);
    }
    expect(hullHealth(64)).toBe(1);
    expect(capturedKind('moto', hullFlags('tank', 1))).toBeUndefined();
  });

  it.each(['moto', 'quad'] as const)('damages an idle %s, skips double damage in the saddle and detonates after a rolling dismount', id => {
    const { mgr, fleet, explode, removeCollider } = setup();
    const v = mgr.spawn(id, new THREE.Vector3(), 0);
    const collider = { handle: 42 } as Parameters<typeof fleet.shot>[0];
    const pack = { source: 'satchel', kind: 'barrel', damage: 420, radius: 10.5, team: 'player' } as const;
    expect(fleet.shot(collider, v.position, 20, 'harrow')).toBe(true);
    expect(v.health).toBe(v.def.maxHealth - 20);
    expect(fleet.blast(v.position, { ...pack, team: 'enemy', damage: 10, source: 'enemy' })).toBe(1);
    const hp = v.health;
    expect(hp).toBe(v.def.maxHealth - 30);
    v.board();
    expect(fleet.blast(v.position, pack)).toBe(0);
    expect(fleet.shot(collider, v.position, 100, 'harrow')).toBe(false);
    expect(v.health).toBe(hp);
    v.phys.velocity.set(0, 0, 15);
    v.phys.speed = 15;
    v.exit();
    v.update(0.05);
    expect(v.position.z).toBeGreaterThan(0);
    expect(fleet.blast(v.position, pack)).toBe(1);
    expect(v.alive).toBe(false);
    expect(fleet.blast(v.position, pack)).toBe(0);
    expect(explode).toHaveBeenCalledTimes(1);
    expect(removeCollider).toHaveBeenCalledTimes(1);
    mgr.clear();
  });

  it('crushes lighter vehicles across the tracks while clearing adjacent lanes and decks', () => {
    const { ctx, mgr, removeCollider } = setup();
    Object.assign(ctx.world.nav, { groundHeight: (_x: number, y: number) => y >= 4 ? 4 : 0 });
    const v = mgr.spawn('quad', new THREE.Vector3(4, 0, 0), 0);
    const adjacent = mgr.spawn('quad', new THREE.Vector3(0, 0, 5), 0);
    const above = mgr.spawn('quad', new THREE.Vector3(0, 4, 0), 0);
    const tank = mgr.spawn('aegis', new THREE.Vector3(), Math.PI / 2);
    tank.phys.velocity.set(7, 0, 0);
    tank.phys.speed = 7;
    for (let i = 0; i < 6; i++) mgr.update(0.05, true);
    expect(v.alive).toBe(false);
    // The pressure wave moves across the shell. The vehicle transform is never squashed.
    expect(v.model.root.scale.toArray()).toEqual([1, 1, 1]);
    mgr.crushUnderTracks(v.position, tank.yaw, tank.def);
    const visible = new THREE.Box3();
    v.model.root.updateMatrixWorld(true);
    v.model.body.traverseVisible(obj => {
      if (obj instanceof THREE.Mesh) visible.union(new THREE.Box3().setFromObject(obj, true));
    });
    expect(visible.max.y).toBeLessThan(0.75);
    expect(removeCollider).toHaveBeenCalledTimes(1);
    expect([tank.alive, adjacent.alive, above.alive]).toEqual([true, true, true]);
    mgr.clear();
    expect(v.model.root.parent).toBeNull();
  });

  it('launches light and tracked vehicles together and leaves the vehicle behind untouched', () => {
    const { mgr } = setup();
    const light = mgr.spawn('quad', new THREE.Vector3(-13, 0, -5), 0);
    const heavy = mgr.spawn('aegis', new THREE.Vector3(3, 0, -14), 0);
    const behind = mgr.spawn('quad', new THREE.Vector3(0, 0, 4), 0);
    expect(mgr.frameKick(new THREE.Vector3(), new THREE.Vector3(0, 0, -1))).toBe(2);
    expect(light.velocity.z).toBeLessThan(heavy.velocity.z);
    expect(heavy.velocity.z).toBeLessThan(-10);
    for (let i = 0; i < 12; i++) mgr.update(1 / 60, true);
    expect(light.position.z).toBeLessThan(-9);
    expect(heavy.position.z).toBeLessThan(-16);
    expect(light.position.y).toBeGreaterThan(1);
    expect(heavy.position.y).toBeGreaterThan(0.5);
    expect(behind.position.toArray()).toEqual([0, 0, 4]);
    mgr.clear();
  });

  it.each([false, true])('throws a parked enemy tank past its own colliders and respects walls (wall %s)', async wall => {
    const { fleet, materials, ctx } = setup();
    const physics = await Physics.create();
    Object.assign(ctx, { physics });
    if (wall) physics.addStaticBox(new THREE.Vector3(0, 3, -13), new THREE.Vector3(5, 3, 0.2), null, 'concrete');
    Object.assign(fleet, { materials, fleet: new Fleet(materials, ctx.render.scene) });
    const tank = fleet.spawnGround('tank', { x: 0, y: 0, z: -5, crew: [], crewTag: null, route: [], tag: null,
      stationary: true, silentSpawn: true, holdYaw: 0, holds: false, parked: true });
    physics.flushQueries();
    expect(fleet.frameKick(new THREE.Vector3(), new THREE.Vector3(0, 0, -1))).toBe(1);
    expect(tank.health).toBeLessThan(tank.def.health);
    for (let i = 0; i < 16; i++) tank.update(1 / 60);
    expect(tank.position.z).toBeLessThan(-8);
    expect(tank.position.y).toBeGreaterThan(1);
    for (let i = 0; i < 60; i++) tank.update(1 / 60);
    expect(tank.position.y).toBeCloseTo(0);
    if (wall) expect(tank.position.z - tank.def.halfLength).toBeGreaterThanOrEqual(-12.8);
    else expect(tank.position.z).toBeLessThan(-14);
    physics.world.free();
  });

  it('walks over soft vehicles, but only a stomp directly overlapping a tank can crush it', () => {
    const { mgr } = setup();
    const at = new THREE.Vector3();
    const light = mgr.spawn('jackal', at, 0);
    const tank = mgr.spawn('aegis', at, Math.PI / 2);
    const step = { halfWidth: 1.5, halfLength: 1, frame: 'step' } as const;
    const stomp = { ...step, frame: 'stomp' } as const;
    expect(mgr.crushUnderTracks(at, 0, step)).toBe(true);
    expect([light.alive, tank.alive]).toEqual([false, true]);
    expect(mgr.crushUnderTracks(new THREE.Vector3(0, 0, 5), 0, stomp)).toBe(false);
    expect(mgr.crushUnderTracks(new THREE.Vector3(0, 4, 0), 0, stomp)).toBe(false);
    expect(mgr.crushUnderTracks(at, 0, stomp)).toBe(true);
    expect(tank.alive).toBe(false);
    mgr.clear();
  });

  it('lets hostile tracks crush a ridden light vehicle and releases the seat and damage interceptor', () => {
    const { ctx, mgr, push } = setup();
    const bike = mgr.spawn('moto', new THREE.Vector3(), 0);
    bike.board();
    mgr.crushUnderTracks(bike.position, 0, DRIVE_VEHICLES.aegis);
    expect(mgr.active).toBe(bike);
    mgr.crushUnderTracks(bike.position, 0, DRIVE_VEHICLES.aegis, true);
    expect(bike.alive).toBe(false);
    expect(mgr.active).toBeNull();
    expect(ctx.player.interceptor).toBeNull();
    expect(push).toHaveBeenCalled();
    mgr.clear();
  });

  it('bends the impacted shell on a private geometry copy and frees it on teardown', () => {
    const { mgr } = setup();
    const v = mgr.spawn('jackal', new THREE.Vector3(), 0);
    const meshes = v.model.meshes.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh);
    const original = meshes.map(m => m.geometry);
    v.absorbDamage(140, new THREE.Vector3(0, 0, 4), false, 'heavy');
    const i = meshes.findIndex((m, i) => m.geometry !== original[i]);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(meshes[i]!.geometry.getAttribute('position').array).not.toEqual(original[i]!.getAttribute('position').array);
    mgr.clear();
    expect(meshes[i]!.geometry).toBe(original[i]);
  });

  it.each([1, -1])('buckles the struck corner and sheds the near wheel from side %i', direction => {
    const { mgr } = setup();
    const victim = mgr.spawn('jackal', new THREE.Vector3(), 0);
    const copy = mgr.spawn('jackal', new THREE.Vector3(16, 0, 0), 0);
    const rig = victim.model;
    const side = (sign: number) => rig.wheelsFront.find(w => sign * w.position.x > 0)!;
    const near = side(direction), far = side(-direction);
    const start = near.position.clone();
    const panels = rig.meshes.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh);
    const originals = panels.map(m => m.geometry);
    const tank = DRIVE_VEHICLES.aegis;
    mgr.crushUnderTracks(new THREE.Vector3(4 * direction, 0, 0), -direction * Math.PI / 2, tank);
    const heights = () => {
      const h = [0, 0];
      rig.root.updateMatrixWorld(true);
      rig.body.traverseVisible(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        const pos = obj.geometry.attributes.position;
        const p = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
          if (Math.abs(p.x) < 0.8) continue;
          const j = p.x * direction > 0 ? 0 : 1;
          h[j] = Math.max(h[j], p.y);
        }
      });
      return h;
    };
    const [low, high] = heights();
    expect(low).toBeLessThan(high - 0.4);
    mgr.crushUnderTracks(new THREE.Vector3(8 * direction, 0, 0), -direction * Math.PI / 2, tank);
    expect(heights()).toEqual([low, high]);
    mgr.update(0.12, false);
    expect(near.position.distanceTo(start)).toBeGreaterThan(0.3);
    expect(far.position.z).toBeCloseTo(start.z);
    mgr.crushUnderTracks(new THREE.Vector3(), -direction * Math.PI / 2, tank);
    expect(heights()[1]).toBeLessThan(high * 0.65);
    expect(copy.alive).toBe(true);
    const i = panels.findIndex((m, j) => m.geometry !== originals[j]);
    expect(i).toBeGreaterThanOrEqual(0);
    const disposed = vi.fn();
    panels[i].geometry.addEventListener('dispose', disposed);
    mgr.clear();
    expect(disposed).toHaveBeenCalledOnce();
    expect(panels[i].geometry).toBe(originals[i]);
  });

  it('folds the middle of a truck wreck and leaves the ends standing until a second pass', () => {
    const { ctx, materials, fleet, mgr } = setup();
    const models = new Fleet(materials, ctx.render.scene);
    const { root, body } = models.ground('truck');
    root.visible = true;
    models.scorch(root);
    const def = VEHICLES.truck;
    const wreck = new Wreck(fleet, root, [], def.wreck, def.halfWidth, def.halfLength, null, true);
    const mesh = body.children.find((obj): obj is THREE.Mesh => obj instanceof THREE.Mesh)!;
    const original = mesh.geometry;
    const height = (from: number, to: number) => {
      let top = 0;
      const p = new THREE.Vector3();
      root.updateMatrixWorld(true);
      body.traverseVisible(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        const pos = obj.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
          if (p.z > from && p.z < to) top = Math.max(top, p.y);
        }
      });
      return top;
    };
    const cab = height(2.8, 4);
    expect(cab).toBeGreaterThan(1);
    wreck.press(new THREE.Vector3(), Math.PI / 2, DRIVE_VEHICLES.aegis);
    expect(wreck.flattened).toBe(true);
    expect(mesh.geometry).not.toBe(original);
    expect(height(-1, 1)).toBeLessThan(1.2);
    expect(height(2.8, 4)).toBeGreaterThan(cab * 0.8);
    wreck.press(new THREE.Vector3(0, 0, 3), Math.PI / 2, DRIVE_VEHICLES.aegis);
    expect(height(2.8, 4)).toBeLessThan(cab * 0.6);
    expect(height(-1, 1)).toBeLessThan(1.2);
    wreck.dispose();
    expect(mesh.geometry).toBe(original);
    mgr.clear();
  });

  it('keeps a fourth impact localized on a rotated chassis without denting its twin', () => {
    const { mgr } = setup();
    const v = mgr.spawn('jackal', new THREE.Vector3(), Math.PI / 2);
    const twin = mgr.spawn('jackal', new THREE.Vector3(10, 0, 0), 0);
    const meshes = (vehicle: DriveableVehicle) => vehicle.model.meshes.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh);
    const clean = meshes(twin).map(m => m.geometry);
    for (let i = 0; i < 3; i++) v.absorbDamage(105, new THREE.Vector3(2.4, 1, -0.95), false, 'heavy');
    const struckWheel = v.model.wheelsFront.find(w => w.position.x > 0)!;
    expect(struckWheel.rotation.z).toBeGreaterThan(0);
    expect(v.model.wheelsFront.find(w => w.position.x < 0)!.rotation.z).toBeCloseTo(0);
    const shell = meshes(v).find((m, i) => m.geometry !== clean[i] && m.geometry.attributes.position.count > 500)!;
    const before = shell.geometry.attributes.position.array.slice();
    v.absorbDamage(105, new THREE.Vector3(-2.4, 0.95, 0.92), false, 'heavy');
    const after = shell.geometry.attributes.position.array;
    let moved = 0;
    for (let i = 0; i < before.length; i += 3) {
      if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2]) continue;
      moved++;
      expect(before[i + 2]).toBeLessThan(0);
    }
    expect(moved).toBeGreaterThan(5);
    expect(meshes(twin).every((m, i) => m.geometry === clean[i])).toBe(true);
    mgr.clear();
  });

  it('sweeps a descending helicopter from the last belly height across a thin roof', () => {
    const { ctx, fleet, mgr } = setup();
    const nav = vi.fn(() => Number.NaN);
    Object.assign(ctx.world.nav, { groundHeight: nav });
    vi.spyOn(ctx.physics, 'raycast').mockReturnValue({ point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 2, surface: 'concrete' } as RayHit);
    expect(fleet.groundUnder(new THREE.Vector3(0, -2, 0), 3, 1.4)).toBe(0);
    expect(nav.mock.calls[0]!.slice(0, 3)).toEqual([0, expect.closeTo(1.2), 0]);
    mgr.clear();
  });
});

describe('AAA Driveable Vehicles (13-Vehicle Fleet)', () => {
  it('builds sculptural 3D rigs with valid muzzles and bounding boxes for all 13 vehicles', () => {
    const mats = makeMaterials();
    expect(DRIVE_VEHICLE_ORDER).toHaveLength(13);
    for (const id of DRIVE_VEHICLE_ORDER) {
      const rig = buildVehicleModel(id, mats);
      expect(rig.root.children.length).toBeGreaterThan(0);
      rig.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(rig.root);
      expect(box.isEmpty()).toBe(false);
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeGreaterThan(0.6);
      expect(size.y).toBeGreaterThan(0.8);
      expect(size.z).toBeGreaterThan(1.8);
      expect(rig.muzzles.main).toBeInstanceOf(THREE.Object3D);
    }
  });

  it('[E] exit bug fix: pressing interact exits cleanly without re-boarding on the same frame', () => {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    const jackal = mgr.spawn('jackal', new THREE.Vector3(0, 0, 0), 0);

    // Board via [E].
    h.justPressed.add('interact');
    mgr.update(1 / 30, true);
    expect(jackal.occupied).toBe(true);
    expect(mgr.active).toBe(jackal);

    // Press [E] on the next tick to exit — MUST stay exited on the same frame!
    mgr.update(1 / 30, true);
    expect(jackal.occupied).toBe(false);
    expect(mgr.active).toBeNull();
    expect(h.seats.occupied).toBe(false);

    // Even if interact is still flagged during brief cooldown, must NOT accidentally re-board.
    mgr.update(1 / 30, true);
    expect(jackal.occupied).toBe(false);

    mgr.clear();
  });

  it('exitLocked prevents accidental [E] bail-out, removes E EXIT hint, and allows programmatic exit', () => {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    const lancer = mgr.spawn('lancer', new THREE.Vector3(0, 120, 0), 0, { exitLocked: true });

    expect(lancer.board(0)).toBe(true);
    expect(lancer.occupied).toBe(true);
    expect(h.seats.seat?.noWayOut).toBe(true);
    expect(h.seats.seat?.hintText).not.toContain('E EXIT');

    // Pressing [E] while exitLocked must NOT eject the pilot!
    h.justPressed.add('interact');
    mgr.update(1 / 30, true);
    expect(lancer.occupied).toBe(true);
    expect(mgr.active).toBe(lancer);
    expect(h.seats.occupied).toBe(true);

    // Programmatic quiet exit (cutscenes/reset/destruction) still works cleanly.
    lancer.exit(true);
    expect(lancer.occupied).toBe(false);
    expect(h.seats.occupied).toBe(false);

    mgr.clear();
  });

  it('boost hysteresis locks empty fuel until 22% refill (zero Shift camera chatter)', () => {
    const def = DRIVE_VEHICLES.jackal;
    const st = createPhysicsState(new THREE.Vector3(), 0);
    const inp = emptyInput();
    inp.throttle = 1;
    inp.boost = true;
    const world = { nav: { groundHeight: () => 0 } } as unknown as Ctx['world'];

    // Drain boost fuel until empty -> boostLocked MUST latch true immediately!
    for (let i = 0; i < 120 && !st.boostLocked; i++) {
      stepVehiclePhysics(def, st, inp, 1 / 30, world, undefined, true);
    }
    expect(st.boostLocked).toBe(true);
    expect(st.boosting).toBe(false);

    // While refilling from 0 -> 0.22, boost MUST remain cleanly locked off with ZERO frame-to-frame chatter!
    let toggles = 0;
    let prev = st.boosting;
    for (let i = 0; i < 20; i++) {
      stepVehiclePhysics(def, st, inp, 1 / 30, world, undefined, true);
      if (st.boosting !== prev) {
        toggles++;
        prev = st.boosting;
      }
    }
    expect(toggles).toBe(0);
    expect(st.boostFuel).toBeGreaterThan(0.1);
  });

  it('true ramp jumping launches vehicles off ramp crests while keeping flat driving grounded', () => {
    const def = DRIVE_VEHICLES.jackal;
    const st = createPhysicsState(new THREE.Vector3(0, 0, 0), 0);
    st.velocity.set(0, 0, 26);
    const inp = emptyInput();
    inp.throttle = 1;

    // Synthetic ramp: rises from z=2..14 (height 0 -> 4.2m), then drops back to flat desert y=0 after z=14!
    const rampWorld = {
      nav: {
        groundHeight: (_x: number, _y: number, z: number) => (z >= 2 && z <= 14 ? ((z - 2) / 12) * 4.2 : 0),
      },
    } as unknown as Ctx['world'];

    let launched = false;
    let maxY = 0;
    for (let i = 0; i < 45; i++) {
      stepVehiclePhysics(def, st, inp, 1 / 30, rampWorld, undefined, true);
      if (!st.grounded && st.velocity.y > 4) launched = true;
      maxY = Math.max(maxY, st.position.y);
    }
    expect(launched).toBe(true);
    expect(maxY).toBeGreaterThan(4.6);
  });

  it('keeps the Aegis world and gunner muzzles just beyond the howitzer brake', () => {
    const rig = buildVehicleModel('aegis', makeMaterials());
    const barrel = rig.barrel!;
    const muzzle = rig.muzzles.main;
    expect(muzzle.parent).toBe(barrel);
    expect(muzzle.position.z).toBeCloseTo(-AEGIS_MAIN.muzzle[2]);
    rig.root.updateMatrixWorld(true);
    const tip = new THREE.Box3().setFromObject(barrel).max.z;
    const gap = muzzle.getWorldPosition(new THREE.Vector3()).z - tip;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(0.05);
  });

  it('loads the Aegis howitzer with HE and switches to flatter, harder-hitting AP on reload', () => {
    const h = makeDriveHarness();
    const tank = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'aegis', new THREE.Vector3(), 0);
    tank.board();
    h.held.add('fire');
    tank.update(1 / 60);
    const he = h.spawnProjectile.mock.calls[0]![0];
    expect(he).toMatchObject({ source: 'aegis_cannon', kind: 'shell', explosion: { radius: 10.5 } });
    h.held.clear();
    h.justPressed.add('reload');
    tank.update(1 / 60);
    h.justPressed.clear();
    for (let i = 0; i < 130; i++) tank.update(1 / 60);
    h.held.add('fire');
    tank.update(1 / 60);
    const ap = h.spawnProjectile.mock.calls[1]![0];
    expect(ap.gravity).toBeLessThan(he.gravity);
    expect(ap.damage).toBeGreaterThan(he.damage);
    expect(ap.explosion.radius).toBeLessThan(he.explosion.radius);
  });

  it('keeps the main gun and cupola visible only in their own first-person view', () => {
    const h = makeDriveHarness();
    const tank = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'aegis', new THREE.Vector3(36, 0, 12), 0);
    tank.board();
    h.justPressed.add('slide');
    h.held.add('fire');
    tank.update(1 / 60);
    const main = h.ctx.render.scene.getObjectByName('aegis_main')!;
    expect(main.visible).toBe(true);
    expect(main.position.x).toBeCloseTo(36);
    expect(tank.model.turret?.visible).toBe(false);
    const slide = main.children[1]!;
    expect(h.spawnProjectile.mock.calls[0]![0].origin.x).toBeCloseTo(36);
    h.held.clear();
    h.justPressed.clear();
    tank.update(1 / 60);
    expect(slide.position.z).toBeGreaterThan(0.25);
    for (let i = 0; i < 36; i++) tank.update(1 / 60);
    expect(slide.position.z).toBeLessThan(0.01);
    tank.switchSeat(1);
    const origins: THREE.Vector3[] = [];
    h.spawnProjectile.mockImplementation(({ origin }) => {
      const mount = h.ctx.render.scene.getObjectByName('aegis_cupola')!;
      origins.push(mount.worldToLocal(origin.clone()));
    });
    h.held.add('fire');
    tank.update(1 / 60);
    const cupola = h.ctx.render.scene.getObjectByName('aegis_cupola')!;
    expect(cupola.visible).toBe(true);
    const barrels = cupola.children[1]!;
    tank.update(1 / 60);
    expect(barrels.position.z).toBeGreaterThan(0);
    for (let i = 0; i < 21; i++) {
      tank.update(1 / 60);
      expect(barrels.rotation.z).toBe(0);
    }
    expect(origins).toHaveLength(5);
    expect(origins[0]!.x).toBeLessThan(origins[1]!.x);
    expect(origins[2]!.x).toBeLessThan(origins[3]!.x);
    expect(origins[0]!.y).toBeGreaterThan(origins[2]!.y);
    expect(origins[4]!.x).toBeCloseTo(origins[0]!.x);
    expect(tank.model.cupola!.parent).toBe(tank.model.subTurret);
    expect(tank.model.cupola!.rotation.z).toBe(0);
    expect(main.visible).toBe(false);
    tank.switchSeat(0, true);
    expect(cupola.visible).toBe(false);
    expect(tank.model.turret?.visible).toBe(true);
    tank.dispose();
    expect(main.parent).toBeNull();
    expect(cupola.parent).toBeNull();
  });

  it.each(['humvee', 'truck', 'tank'] as const)('uses only a single .50 on a captured %s roof', kind => {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    const vehicle = mgr.completeHijack(kind, new THREE.Vector3(), 0, new THREE.Vector3(), 1, true)!;
    vehicle.switchSeat(1);
    expect(vehicle.activeSeatSpec.mountGun).toBe('hmg');
    expect(vehicle.activeSeatSpec.secondary).toBeUndefined();
    expect(vehicle.activeSeatSpec.holdRToggleSecondary).toBeFalsy();
    h.held.add('reload');
    for (let i = 0; i < 15; i++) vehicle.update(1 / 30);
    expect(vehicle.secondaryModeSelected).toBe(false);
    h.held.clear();
    h.held.add('fire');
    vehicle.update(1 / 30);
    expect(h.fireRay).toHaveBeenCalled();
    expect(h.spawnProjectile).not.toHaveBeenCalled();
    expect(h.ctx.render.scene.getObjectByName('roof_hmg')?.visible).toBe(true);
    mgr.clear();
  });

  it('carries boost speed into coasting and gives the Jackal distinct braking and drift responses', () => {
    const def = DRIVE_VEHICLES.jackal;
    const simulate = (throttle: number, steer: number, handbrake: boolean, ticks = 30) => {
      const st = createPhysicsState(new THREE.Vector3(), 0, new THREE.Vector3(0, 0, def.boostSpeed));
      const input = { ...emptyInput(), throttle, steer, handbrake };
      for (let i = 0; i < ticks; i++) stepVehiclePhysics(def, st, input, 1 / 60, undefined, undefined, true);
      return st;
    };
    expect(simulate(1, 0, false, 1).speed).toBeGreaterThan(def.boostSpeed * 0.95);
    const coast = simulate(0, 0, false);
    const stop = simulate(0, 0, true);
    const slide = simulate(1, 1, true);
    expect(coast.speed).toBeGreaterThan(def.boostSpeed * 0.72);
    expect(stop.speed).toBeLessThan(coast.speed - 5);
    expect(slide.drifting).toBe(true);
    expect(slide.speed).toBeGreaterThan(stop.speed);
    expect(slide.speed).toBeLessThan(def.boostSpeed);
    expect(Math.abs(slide.yaw)).toBeGreaterThan(Math.abs(simulate(1, 1, false).yaw));
  });

  it('changes jet throttle at the same rate at 30 and 120 Hz', () => {
    const advance = (hz: number) => {
      const st = createPhysicsState(new THREE.Vector3(0, 120, 0), 0);
      st.vtolMode = false;
      st.groundY = 0;
      st.airThrottle = 0.5;
      const input = { ...emptyInput(), throttle: 1 };
      for (let i = 0; i < hz / 2; i++) stepVehiclePhysics(DRIVE_VEHICLES.raptor, st, input, 1 / hz, undefined, undefined, true);
      return st.airThrottle;
    };
    expect(advance(30)).toBeCloseTo(advance(120), 4);
    expect(advance(120)).toBeGreaterThan(0.7);
  });

  it('plays one continuous Warthog burst per trigger hold and stops it on release or exit', () => {
    const h = makeDriveHarness();
    const jet = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'warthog', new THREE.Vector3(0, 35, 0), 0);
    jet.board();
    h.held.add('fire');
    const step = (n: number) => { for (let i = 0; i < n; i++) jet.update(1 / 60); };
    step(35);
    expect(h.spawnProjectile.mock.calls.length).toBeGreaterThan(6);
    expect(h.spawnProjectile.mock.calls[0]![0]).toMatchObject({ damage: 228, explosion: { damage: 180 } });
    const bursts = () => h.startLoop.mock.calls.flatMap(([id], i) => id === 'warthog_burst_loop' ? [h.startLoop.mock.results[i]!.value] : []);
    expect(bursts()).toHaveLength(1);
    expect(bursts()[0].stop).not.toHaveBeenCalled();
    h.held.clear();
    step(12);
    expect(bursts()[0].stop).toHaveBeenCalledOnce();
    expect(h.audioPlay.mock.calls.filter(([id]) => id === 'warthog_runout')).toHaveLength(1);
    h.held.add('fire');
    step(8);
    expect(bursts()).toHaveLength(2);
    jet.exit(true);
    expect(bursts()[1].stop).toHaveBeenCalledOnce();
    jet.dispose();
  });

  it('Jackal accelerates, drifts, runs [Q] auto-turret, and mounts 3D Hybrid Gun in Seat 2 1P', () => {
    const h = makeDriveHarness();
    const jackal = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'jackal', new THREE.Vector3(), 0);
    expect(jackal.board(0)).toBe(true);

    h.held.add('forward');
    h.held.add('dash');
    for (let i = 0; i < 45; i++) jackal.update(1 / 30);
    expect(jackal.speed).toBeGreaterThan(22);

    h.held.add('right');
    h.held.add('jump');
    for (let i = 0; i < 15; i++) jackal.update(1 / 30);
    expect(jackal.phys.drifting).toBe(true);

    // Toggle [Q] AI roof auto-turret.
    h.held.clear();
    h.justPressed.add('stim');
    jackal.update(1 / 30);
    h.justPressed.clear();
    for (let i = 0; i < 10; i++) jackal.update(0.05);
    expect(h.fireRay).toHaveBeenCalled();

    // Switch to Seat 2 (Roof Gunner) -> hides exterior turret so 1P 3D Hybrid Gun renders cleanly!
    jackal.switchSeat(1);
    expect(jackal.activeSeatSpec.mountGun).toBe('hybrid');
    expect(jackal.model.turret?.visible).toBe(false);
    // RMB zooms the optic (does NOT fire grenades)
    h.held.add('aim');
    jackal.update(1 / 30);
    expect(jackal.zoomed).toBe(true);
    expect(h.spawnProjectile).not.toHaveBeenCalled();
    h.held.delete('aim');
    // Hold R >= 0.35s switches active mode to 40mm Smart-AGL, then LMB fires arcing grenades!
    h.held.add('reload');
    for (let i = 0; i < 14; i++) jackal.update(1 / 30);
    h.held.delete('reload');
    expect(jackal.secondaryModeSelected).toBe(true);
    h.held.add('fire');
    jackal.update(1 / 30);
    expect(h.spawnProjectile).toHaveBeenCalled();

    jackal.dispose();
  });

  it('Nomad Quad and Razor Moto lean-to-turn and unholster hand-held weapons in Passenger Seat 2', () => {
    const h = makeDriveHarness();
    const moto = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'moto', new THREE.Vector3(), 0);
    expect(moto.board(0)).toBe(true);

    h.held.add('forward');
    h.held.add('right');
    for (let i = 0; i < 30; i++) moto.update(1 / 30);
    // Deep motorcycle banking roll!
    expect(Math.abs(moto.phys.roll)).toBeGreaterThan(0.25);

    // Switch to Pillion Seat 2 -> actual hand-held player weapons unholstered!
    h.held.clear();
    moto.switchSeat(1);
    expect(moto.activeSeatSpec.passengerWeapons).toBe(true);
    expect(h.setHolstered).toHaveBeenCalledWith(false);
    moto.dispose();
  });

  it('Viper hovers, dune-hops, charges & blasts Particle Lance beam, and triggers [Q] Overcharge', () => {
    const def = DRIVE_VEHICLES.viper;
    const st = createPhysicsState(new THREE.Vector3(0, 0, 0), 0);
    const inp = emptyInput();
    const world = { nav: { groundHeight: () => 0 } } as unknown as Ctx['world'];

    for (let i = 0; i < 30; i++) stepVehiclePhysics(def, st, inp, 1 / 30, world, undefined, true);
    expect(st.position.y).toBeGreaterThan(0.6);

    inp.handbrake = true;
    stepVehiclePhysics(def, st, inp, 1 / 30, world, undefined, true);
    expect(st.velocity.y).toBeGreaterThan(5);

    // Charge Particle Lance beam to full charge and fire!
    const h = makeDriveHarness();
    const viper = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'viper', new THREE.Vector3(), 0);
    viper.board(0);
    h.held.add('fire');
    for (let i = 0; i < 30; i++) viper.update(1 / 30);
    expect(h.fireRay).toHaveBeenCalledWith(expect.any(THREE.Vector3), expect.any(THREE.Vector3), expect.objectContaining({ source: 'viper_lance', armorPiercing: true }));
    expect(h.explode).toHaveBeenCalled();

    // [Q] Overcharge refills boost fuel.
    h.held.clear();
    viper.phys.boostFuel = 0.2;
    h.justPressed.add('stim');
    viper.update(1 / 30);
    expect(viper.phys.boostFuel).toBe(1);
    viper.dispose();
  });

  it('Kestrel engages FLIR Thermal Cam in Seat 2, auto-hovers, and breaks missile lock with [Q] IR Flares', () => {
    const h = makeDriveHarness();
    const kestrel = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'kestrel', new THREE.Vector3(), 0);
    expect(kestrel.board(0)).toBe(true);

    h.held.add('jump');
    for (let i = 0; i < 45; i++) kestrel.update(1 / 30);
    expect(kestrel.position.y).toBeGreaterThan(6);

    // Switch to Seat 2 (FLIR Chin Gunner) -> thermal CSS filter applied & auto-hover holds altitude!
    h.held.clear();
    kestrel.switchSeat(1);
    expect(kestrel.activeSeatSpec.hudMode).toBe('thermal');
    expect(h.domElement.style.filter).toContain('grayscale');

    for (let i = 0; i < 35; i++) kestrel.update(1 / 30);
    expect(kestrel.position.y).toBeGreaterThan(5);

    // Incoming enemy missile sets warning; [Q] Flares activates countermeasure & intercepts!
    h.hasIncomingEnemyMissile.mockReturnValue(true);
    kestrel.update(1 / 30);
    expect(kestrel.isCountermeasureActive).toBe(false);

    h.justPressed.add('stim');
    kestrel.update(1 / 30);
    expect(kestrel.isCountermeasureActive).toBe(true);
    expect(h.interceptEnemyProjectiles).toHaveBeenCalled();
    kestrel.dispose();
  });

  it('Harrier & Warthog toggle VTOL <-> Mach Jet, cycle ordnance on [R], compute CCIP, and drop bombs', () => {
    const h = makeDriveHarness();
    const harrier = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'harrier', new THREE.Vector3(), 0);
    expect(harrier.board(0)).toBe(true);
    expect(harrier.phys.vtolMode).toBe(true);

    // Lift off in VTOL mode!
    h.held.add('jump');
    for (let i = 0; i < 35; i++) harrier.update(1 / 30);
    expect(harrier.position.y).toBeGreaterThan(8);
    h.held.clear();

    // Press [Q] to kick into Mach Jet flight!
    h.justPressed.add('stim');
    harrier.update(1 / 30);
    h.justPressed.clear();
    expect(harrier.phys.vtolMode).toBe(false);

    h.held.add('forward');
    h.held.add('dash');
    for (let i = 0; i < 35; i++) harrier.update(1 / 30);
    expect(harrier.speed).toBeGreaterThan(45);

    // Drop Mk-82 gravity bomb on RMB!
    h.held.add('aim');
    harrier.update(1 / 30);
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'harrier_bomb' }));

    // Cycle [R] ordnance: Mk-82 HE -> BLU-27 NAPALM BOMBS -> AIM-9 / AGM LOCK MISSILES -> HYDRA-70 ROCKETS!
    h.held.clear();
    h.justPressed.add('reload');
    harrier.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('NAPALM'), expect.any(String));

    // Fire in Napalm mode and confirm napalm flag is passed to spawnProjectile!
    h.justPressed.clear();
    h.held.add('aim');
    for (let i = 0; i < 20; i++) harrier.update(1 / 30);
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'harrier_napalm', napalm: true }));

    h.held.clear();
    h.justPressed.add('reload');
    harrier.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('LOCK MISSILES'), expect.any(String));
    harrier.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('HYDRA-70'), expect.any(String));
    harrier.dispose();
  });

  it('Bastion deploys, heals/resupplies, and computes AA Lead Pips on enemy choppers in Seat 2', () => {
    const h = makeDriveHarness();
    const bastion = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'bastion', new THREE.Vector3(), 0);
    bastion.board(0);

    // Add a live flying enemy chopper to radar and switch to AA Vulcan Seat 2!
    h.radarTargets.push({
      id: 77,
      kind: 'chopper',
      label: 'ATTACK CHOPPER',
      position: new THREE.Vector3(0, 28, 60),
      velocity: new THREE.Vector3(14, 0, 0),
      airborne: true,
    });
    bastion.switchSeat(1);
    bastion.update(1 / 30);
    const hud = (h.seats.seat as { vehicleHud?: { leadPips: readonly (readonly [number, number, number])[] } })?.vehicleHud;
    expect(hud?.leadPips.length).toBe(1);
    // Lead pip sits ahead of the chopper's x-position along its velocity!
    expect(hud!.leadPips[0]![0]).toBeGreaterThan(1);

    // Deploy outriggers with [Q] and confirm heal & resupply aura!
    bastion.switchSeat(0);
    h.justPressed.add('stim');
    bastion.update(1 / 30);
    h.justPressed.clear();
    expect(bastion.phys.deployed).toBe(true);
    for (let i = 0; i < 30; i++) bastion.update(0.06);
    expect(h.heal).toHaveBeenCalled();
    expect(h.addAmmo).toHaveBeenCalled();

    bastion.dispose();
  });

  it('tiered GTA roadkill, pushable wrecks, and kamikaze ramming work cleanly', () => {
    const h = makeDriveHarness();
    const jackal = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'jackal', new THREE.Vector3(), 0);
    jackal.board(0);

    // Tier 1: low-medium speed (9 m/s) -> non-gib hood vault ragdoll!
    jackal.phys.velocity.set(0, 0, 9);
    h.mockEnemy.position.set(0, 0, 1);
    h.mockEnemy.center.set(0, 1.1, 1);
    jackal.update(0.06);
    expect(h.applyDamage).toHaveBeenCalledWith(h.mockEnemy, expect.objectContaining({ gib: false }));
    expect(h.pushWrecks).toHaveBeenCalled();

    // Tier 2: high speed (18 m/s) side-clipped -> partial dismemberment (arm/leg region) without full gib!
    h.applyDamage.mockClear();
    h.held.add('forward');
    h.mockEnemy.position.set(1.0, 0, 2);
    for (let i = 0; i < 10; i++) {
      jackal.phys.velocity.set(0, 0, 18);
      jackal.update(0.06);
    }
    const lastCall = h.applyDamage.mock.calls.at(-1) as unknown[] | undefined;
    const tier2Call = lastCall?.[1] as { gib?: boolean; region?: string } | undefined;
    expect(tier2Call?.gib).toBe(false);
    expect(['armL', 'armR', 'legL', 'legR']).toContain(tier2Call?.region);

    jackal.dispose();
  });

  it.each(['truck', 'tank', 'chopper'] as const)('keeps the Outpost %s hostile on interact, hold, and grapple', kind => {
    const h = makeDriveHarness();
    const fleet = new VehicleSystem({ ctx: h.ctx, enemies: h.ctx.enemies } as AiWorld);
    Object.assign(h.ctx.enemies, { vehicles: fleet });
    const hull = {
      uid: 7, alive: true, retired: false, tag: 'test', def: { kind, name: kind, health: 100 }, health: 100,
      position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), remove: vi.fn(),
      nearest: (_p: THREE.Vector3, out: { distance: number }) => { out.distance = 1; },
    };
    fleet.live.push(hull as unknown as typeof fleet.live[number]);
    expect(fleet.findHijackable(h.ctx.player.position, 6)?.id).toBe(7);
    const unitGone = vi.fn();
    Object.assign(h.ctx, { campaign: { runner: { mission: OUTPOST }, unitGone } });
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    h.justPressed.add('interact');
    h.held.add('interact');
    for (let i = 0; i < 60; i++) mgr.update(1 / 60, true);
    h.ctx.events.emit('vehicle:grapple_hijack', { vehicleId: 7 });
    expect(fleet.hijack(7)).toBeNull();
    expect(mgr.completeHijack(kind, hull.position, 0, new THREE.Vector3(), 1, true)).toBeNull();
    expect(h.follow).not.toHaveBeenCalled();
    expect(h.hold).not.toHaveBeenCalled();
    expect(h.award).not.toHaveBeenCalled();
    expect(mgr.vehicles).toHaveLength(0);
    expect(fleet.live).toEqual([hull]);
    expect(hull.remove).not.toHaveBeenCalled();
    expect(unitGone).not.toHaveBeenCalled();
    mgr.clear();
  });

  it('Badlands 13-vehicle Motor Pool stages all 13 distinct vehicles with clean clearance and hijack works', () => {
    const ids = new Set<DriveVehicleId>(BADLANDS_MOTOR_POOL.map(s => s.id));
    expect(ids.size).toBe(13);
    // Ensure zero overlap between any two staged vehicles.
    for (let i = 0; i < BADLANDS_MOTOR_POOL.length; i++) {
      for (let j = i + 1; j < BADLANDS_MOTOR_POOL.length; j++) {
        const a = BADLANDS_MOTOR_POOL[i]!.at;
        const b = BADLANDS_MOTOR_POOL[j]!.at;
        const dist = Math.hypot(a[0] - b[0], a[2] - b[2]);
        expect(dist).toBeGreaterThanOrEqual(4.5);
      }
    }

    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());
    h.setHijack(
      {
        id: 11,
        kind: 'humvee',
        label: 'ENEMY TECHNICAL',
        armored: false,
        position: new THREE.Vector3(2, 0, 0),
        quaternion: new THREE.Quaternion(),
        health: 220,
        maxHealth: 260,
        airborne: false,
        distance: 2,
      },
      { kind: 'humvee', position: new THREE.Vector3(2, 0, 0), yaw: 0.5, velocity: new THREE.Vector3(0, 0, 8), healthFraction: 0.85 },
    );
    h.justPressed.add('interact');
    mgr.update(1 / 30, true);
    expect(mgr.active?.def.id).toBe('jackal');
    expect(h.award).toHaveBeenCalledWith(200, 'VEHICLE HIJACKED!', expect.any(THREE.Vector3));
    mgr.clear();
  });

  it('Badlands terminal stages ground/rotorcraft on the vehicle bay and jets on the north airstrip, replacing pad clutter cleanly', () => {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, vi.fn());

    // 1. Spawn a tank on the staging pad vehicle bay
    const tank = mgr.stageBadlandsVehicle('aegis', false);
    expect(tank.def.id).toBe('aegis');
    expect(tank.position.x).toBeCloseTo(-4.5, 1);
    expect(tank.position.z).toBeCloseTo(-5.5, 1);
    expect(mgr.vehicles.length).toBe(1);

    // 2. Spawning a second ground vehicle while tank is still sitting on the pad replaces the unoccupied pad vehicle cleanly
    const bastion = mgr.stageBadlandsVehicle('bastion', false);
    expect(bastion.def.id).toBe('bastion');
    expect(mgr.vehicles.length).toBe(1);

    // 3. Drive/move the bastion out into the basin, then spawn a chopper -> bastion is preserved!
    bastion.parkAt(new THREE.Vector3(60, 0, -40), 0);
    const kestrel = mgr.stageBadlandsVehicle('kestrel', false);
    expect(kestrel.def.id).toBe('kestrel');
    expect(mgr.vehicles.length).toBe(2);

    // 4. Spawn a fixed-wing jet -> stages on the clear north airstrip threshold (-28 Z) facing North
    const raptor = mgr.stageBadlandsVehicle('raptor', false);
    expect(raptor.def.id).toBe('raptor');
    expect(raptor.position.x).toBeCloseTo(0, 1);
    expect(raptor.position.z).toBeCloseTo(-28, 1);
    expect(mgr.vehicles.length).toBe(3);

    // 5. Board a freshly spawned Warthog and clear unoccupied vehicles -> keeps occupied Warthog only
    const warthog = mgr.stageBadlandsVehicle('warthog', true);
    expect(mgr.active).toBe(warthog);
    expect(mgr.unoccupiedCount).toBe(2);
    expect(mgr.clearUnoccupied()).toBe(2);
    expect(mgr.vehicles.length).toBe(1);
    expect(mgr.active).toBe(warthog);

    mgr.clear();
  });

  it('every driveable vehicle engine loop, dual-layer loop, and weapon/alt audio ID exists in CATALOG', () => {
    for (const id of DRIVE_VEHICLE_ORDER) {
      const def = DRIVE_VEHICLES[id];
      expect(lookup(def.engineLoop), `${id} engineLoop ${def.engineLoop}`).toBeDefined();
      if (def.engineLayerLoop) {
        expect(lookup(def.engineLayerLoop), `${id} engineLayerLoop ${def.engineLayerLoop}`).toBeDefined();
      }
      for (const seat of def.seats) {
        for (const w of [seat.primary, seat.secondary]) {
          if (!w) continue;
          expect(lookup(w.audio), `${id}/${seat.name}/${w.name} audio ${w.audio}`).toBeDefined();
          for (const alt of [w.altMode, w.thirdMode, w.fourthMode]) {
            if (alt?.audio) {
              expect(lookup(alt.audio), `${id}/${seat.name}/${alt.name} audio ${alt.audio}`).toBeDefined();
            }
          }
        }
      }
    }
  });

  it('player-favorable ramming caps self-damage and prevents low-speed W bounce spam via cooldown', () => {
    const h = makeDriveHarness();
    const jackal = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'jackal', new THREE.Vector3(), 0);
    jackal.board(0);
    const startHp = jackal.health;

    // High-speed ram into an enemy vehicle while holding W.
    h.vehicleRam.mockReturnValue({ hit: true, armored: false, killed: false, point: new THREE.Vector3(0, 1, 3) });
    h.held.add('forward');
    jackal.phys.velocity.set(0, 0, 22);
    jackal.update(1 / 30);
    const hpAfterFirstHit = jackal.health;
    expect(hpAfterFirstHit).toBeLessThan(startHp);
    // Self-damage is strongly capped (<= 10% of maxHealth even at high speed).
    expect(startHp - hpAfterFirstHit).toBeLessThanOrEqual(jackal.def.maxHealth * 0.1 + 1);

    // Subsequent rapid frames holding W while bouncing must NOT apply spam damage!
    for (let i = 0; i < 15; i++) {
      jackal.phys.velocity.set(0, 0, 14);
      jackal.update(1 / 30);
    }
    expect(jackal.health).toBe(hpAfterFirstHit);
    jackal.dispose();
  });

  it('Jackal [Q] Auto-Turret dynamically switches between 40mm Smart-AGL (clusters) and .50 Cal HMG (close solo)', () => {
    const h = makeDriveHarness();
    const jackal = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'jackal', new THREE.Vector3(), 0);
    jackal.board(0);

    // Enable Auto-Turret with [Q].
    h.justPressed.add('stim');
    jackal.update(1 / 30);
    h.justPressed.clear();

    // Cluster of 2 enemies at 28m -> auto-turret selects 40mm Smart-AGL!
    h.mockEnemy.position.set(0, 0, 28);
    h.mockEnemy.center.set(0, 1.1, 28);
    const buddy = {
      ...h.mockEnemy,
      uid: 902,
      position: new THREE.Vector3(2.5, 0, 28),
      center: new THREE.Vector3(2.5, 1.1, 28),
      char: { mesh: new THREE.Group() },
    };
    h.enemiesList.push(buddy);
    for (let i = 0; i < 12; i++) jackal.update(0.1);
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'jackal_auto_agl' }));

    // Close solo enemy at 9m -> switches back to .50 Cal HMG (no self-blast)!
    h.enemiesList.length = 1;
    h.mockEnemy.position.set(0, 0, 9);
    h.mockEnemy.center.set(0, 1.1, 9);
    h.fireRay.mockClear();
    for (let i = 0; i < 12; i++) jackal.update(0.1);
    expect(h.fireRay).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ source: 'jackal_auto_turret' }),
    );

    jackal.dispose();
  });

  it('Kestrel Pilot 1P uses Attack Chopper Killstreak Cam with zero exterior clipping and Gunner uses FLIR Thermal', () => {
    const h = makeDriveHarness();
    const kestrel = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'kestrel', new THREE.Vector3(), 0);
    kestrel.board(0);
    expect(kestrel.activeSeatSpec.hudMode).toBe('chopper');

    // Toggle to 1P via [C] -> exterior body hidden so gun/canopy never clips camera!
    (kestrel as unknown as { keyCPressed: boolean }).keyCPressed = true;
    kestrel.update(1 / 30);
    const hud1p = (h.seats.seat as { vehicleHud?: { cameraLabel: string; hudMode: string } } | null)?.vehicleHud;
    expect(hud1p?.cameraLabel).toBe('1P');
    expect(hud1p?.hudMode).toBe('chopper');
    expect(kestrel.model.body.visible).toBe(false);

    // Switch to Seat 2 (Gunner) -> thermal mode active and body still hidden cleanly in 1P.
    kestrel.switchSeat(1);
    kestrel.update(1 / 30);
    expect(kestrel.activeSeatSpec.hudMode).toBe('thermal');
    expect(kestrel.model.body.visible).toBe(false);
    kestrel.dispose();
  });

  it('Jet Mach right bank leans right with matching camera roll, populates Gun-Tracking Pipper, and Moto leans into turns', () => {
    const h = makeDriveHarness();
    const warthog = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'warthog', new THREE.Vector3(0, 30, 0), 0);
    warthog.board(0);
    warthog.phys.vtolMode = false;
    warthog.phys.position.set(0, 30, 0);
    warthog.phys.velocity.set(0, 0, 55);

    // Hold right turn in Mach flight: right wing drops (phys.roll > 0) and camera rolls matching cockpit bank (seat.view.roll < 0).
    h.held.add('forward');
    h.held.add('right');
    for (let i = 0; i < 20; i++) warthog.update(1 / 30);
    expect(warthog.phys.roll).toBeGreaterThan(0.1);
    const seat = h.seats.seat as unknown as {
      view: { roll: number };
      vehicleHud?: { gunPipWorld?: readonly [number, number, number] | null; ccipLabel?: string } | null;
    };
    expect(seat.view.roll).toBeLessThan(-0.02);
    expect(seat.vehicleHud?.gunPipWorld).not.toBeNull();
    expect(seat.vehicleHud?.ccipLabel).toBe('CCIP HE');
    warthog.dispose();

    // Moto leans INTO a right turn (positive phys.roll = right side drops).
    const motoDef = DRIVE_VEHICLES.moto;
    const motoPhys = createPhysicsState(new THREE.Vector3(), 0);
    const world = { nav: { groundHeight: () => 0 } } as unknown as Ctx['world'];
    const inp = emptyInput();
    inp.throttle = 1;
    inp.steer = 1;
    for (let i = 0; i < 40; i++) {
      stepVehiclePhysics(motoDef, motoPhys, inp, 1 / 30, world, undefined, true);
    }
    expect(motoPhys.roll).toBeGreaterThan(0.1);
  });

  it('abandoned airborne helicopter spirals down and explodes on impact while preserving bodyBaseY on aircraft models', () => {
    const h = makeDriveHarness();
    const valkyrie = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'valkyrie', new THREE.Vector3(), 0);
    valkyrie.update(1 / 30);
    // Aircraft bodyBaseY keeps landing gear on ground without sinking.
    expect(valkyrie.model.body.position.y).toBeGreaterThanOrEqual(1.4);

    // Take off high, then bail out while airborne -> enters abandonedFall, drops, and explodes on slam!
    valkyrie.board(0);
    valkyrie.phys.position.set(0, 18, 0);
    valkyrie.phys.velocity.set(0, 0, 10);
    valkyrie.exit(false);
    expect(valkyrie.occupied).toBe(false);

    for (let i = 0; i < 120 && valkyrie.alive; i++) {
      valkyrie.update(1 / 30);
    }
    expect(valkyrie.alive).toBe(false);
    expect(h.explode).toHaveBeenCalled();
    valkyrie.dispose();
  });

  it('aircraft bombs drop modeled 3D HE & Napalm meshes with no trail/muzzleFlash, kachunk release audio, and Doppler falling whistle', () => {
    expect(lookup('bomb_release')).toBeDefined();
    expect(lookup('bomb_whistle_loop')).toBeDefined();

    const h = makeDriveHarness();
    const muzzleFlash = vi.fn();
    (h.ctx.fx as unknown as { muzzleFlash: typeof muzzleFlash }).muzzleFlash = muzzleFlash;
    const playSpy = h.ctx.audio.play as ReturnType<typeof vi.fn>;

    const warthog = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'warthog', new THREE.Vector3(0, 40, 0), 0);
    warthog.board(0);
    warthog.phys.velocity.set(0, 0, 52);
    playSpy.mockClear();
    muzzleFlash.mockClear();

    // Drop HE MK-84 bomb (secondary fire = 'aim').
    h.held.add('aim');
    warthog.update(1 / 30);
    h.held.delete('aim');

    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'shell',
      source: 'warthog_bomb',
      bomb: true,
      trail: 'none',
    }));
    expect(muzzleFlash).not.toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalledWith('bomb_release', expect.any(Object));
    expect(playSpy).not.toHaveBeenCalledWith('mortar_whistle', expect.any(Object));
    warthog.dispose();

    // Verify Projectiles starts bomb_whistle_loop with Doppler, sweeps pitch down while falling, renders 3D bomb layers (zero shell/cone), and stops on clear().
    const setPosition = vi.fn();
    const setPitch = vi.fn();
    const setVolume = vi.fn();
    const stop = vi.fn();
    const startLoop = vi.fn(() => ({ alive: true, setPosition, setPitch, setVolume, stop }));
    const projCtx = {
      render: { scene: new THREE.Scene() },
      time: { elapsed: 0, realDt: 0.05 },
      physics: { raycast: () => null },
      enemies: { raycast: () => null, nearby: () => [], vehicles: undefined },
      fx: { smoke: vi.fn(), ring: vi.fn(), sparks: vi.fn(), impact: vi.fn() },
      audio: { play: vi.fn(), startLoop },
    } as unknown as Ctx;
    const combatStub = { watching: 0, explode: vi.fn(), napalmBurst: vi.fn() } as unknown as Combat;
    const projectiles = new Projectiles(projCtx, combatStub);
    projectiles.init();

    // Spawn 1 HE bomb + 1 Napalm canister bomb.
    projectiles.spawn({
      origin: new THREE.Vector3(0, 80, 0),
      velocity: new THREE.Vector3(0, -3.5, 45),
      kind: 'shell',
      team: 'player',
      damage: 1350,
      source: 'warthog_bomb',
      gravity: 28,
      lifetime: 10,
      trail: 'none',
      size: 1.22,
      bomb: true,
    });
    projectiles.spawn({
      origin: new THREE.Vector3(6, 80, 0),
      velocity: new THREE.Vector3(0, -3.5, 45),
      kind: 'shell',
      team: 'player',
      damage: 540,
      source: 'warthog_napalm',
      gravity: 28,
      lifetime: 10,
      trail: 'none',
      size: 1.08,
      bomb: true,
      napalm: true,
    });

    expect(startLoop).toHaveBeenCalledWith('bomb_whistle_loop', expect.objectContaining({ doppler: true }));
    expect(startLoop).toHaveBeenCalledTimes(2);

    projectiles.update(0.25);
    const pitchEarly = setPitch.mock.calls[0]![0] as number;
    projectiles.update(0.75);
    const pitchLate = setPitch.mock.calls[setPitch.mock.calls.length - 1]![0] as number;
    expect(pitchLate).toBeLessThan(pitchEarly);
    expect(setPosition).toHaveBeenCalled();
    expect((projCtx.fx.smoke as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();

    // Confirm ProjectileVisuals populated the dedicated 3D bomb layers and ZERO shell/cone layers!
    const layers = (projectiles.visuals as unknown as {
      layers: Record<string, { count: number }>;
    }).layers;
    expect(layers.bombHeBody!.count).toBe(1);
    expect(layers.bombHeFins!.count).toBe(1);
    expect(layers.bombHeBand!.count).toBe(1);
    expect(layers.bombNapalmBody!.count).toBe(1);
    expect(layers.bombNapalmBand!.count).toBe(1);
    expect(layers.shell!.count).toBe(0);
    expect(layers.cone).toBeUndefined();
    expect(layers.coneHot).toBeUndefined();

    projectiles.clear();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('registers all responsive vehicle audio recipes & auto-retries dead loop handles with spin-up/down + gear shifts + VTOL cues', () => {
    for (const id of ['jet_turbine_whine_loop', 'veh_afterburner_ignite', 'veh_vtol_shift', 'veh_gear_shift']) {
      const entry = lookup(id);
      expect(entry, `audio catalog missing ${id}`).toBeDefined();
      expect(entry!.priority).toBeGreaterThanOrEqual(6);
    }

    const h = makeDriveHarness();
    // Simulate SoundBank still rendering on initial board (returns dead handle first, then live handle!)
    let callNum = 0;
    const liveStop = vi.fn();
    const liveSetPitch = vi.fn();
    const liveSetVolume = vi.fn();
    h.startLoop.mockImplementation(() => {
      callNum++;
      if (callNum === 1) {
        return { alive: false, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() };
      }
      return { alive: true, setVolume: liveSetVolume, setPitch: liveSetPitch, setPosition: vi.fn(), stop: liveStop };
    });

    const moto = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'moto', new THREE.Vector3(), 0);
    expect(moto.board(0)).toBe(true);
    // First startLoop returned dead handle; next update tick must automatically retry and acquire a live loop!
    h.held.add('forward');
    for (let i = 0; i < 45; i++) moto.update(0.05);
    expect(h.startLoop.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(liveSetPitch).toHaveBeenCalled();
    expect(liveSetVolume).toHaveBeenCalled();
    expect(moto.audioTelemetry.gear).toBeGreaterThanOrEqual(2);
    expect(h.audioPlay).toHaveBeenCalledWith('veh_gear_shift', expect.any(Object));

    // Exiting on ground triggers smooth audible spin-down rather than instant zero!
    moto.exit(false);
    expect(moto.audioTelemetry.running).toBe(true);
    for (let i = 0; i < 60; i++) moto.update(0.05);
    expect(moto.audioTelemetry.running).toBe(false);
    expect(liveStop).toHaveBeenCalled();
    moto.dispose();

    // Harrier VTOL -> Mach toggle fires dedicated nozzle swivel + afterburner ignition + 3 jet audio layers!
    h.audioPlay.mockClear();
    h.startLoop.mockClear();
    const harrier = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'harrier', new THREE.Vector3(), 0);
    expect(harrier.board(0)).toBe(true);
    const loopIds = h.startLoop.mock.calls.map(c => c[0]);
    expect(loopIds).toContain('jet_engine_loop');
    expect(loopIds).toContain('jet_turbine_whine_loop');
    expect(loopIds).toContain('jet_afterburner_loop');
    h.justPressed.add('stim');
    harrier.update(0.05);
    h.justPressed.clear();
    expect(h.audioPlay).toHaveBeenCalledWith('veh_vtol_shift', expect.any(Object));
    expect(h.audioPlay).toHaveBeenCalledWith('veh_afterburner_ignite', expect.any(Object));
    harrier.dispose();
  });

  it('mounts articulated co-op ready visible riders on Quad/Moto/Jackal/Viper/Aircraft and hides only the local rider in 1P', () => {
    const h = makeDriveHarness();
    for (const id of ['quad', 'moto', 'jackal', 'viper', 'kestrel', 'valkyrie'] as const) {
      const rig = buildVehicleModel(id, h.materials);
      expect(rig.riders.length, `${id} should have 2 visible rider sockets`).toBe(2);
      expect(rig.riders.every(r => !r.root.visible)).toBe(true);
    }

    // Quad ATV: 0 riders parked -> 1 rider on solo board -> 2 riders when co-op teammate hops on rear seat!
    const quad = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'quad', new THREE.Vector3(), 0);
    expect(quad.occupiedSeatCount).toBe(0);
    expect(quad.openSeatCount).toBe(2);

    expect(quad.board(0)).toBe(true);
    expect(quad.occupiedSeatCount).toBe(1);
    expect(quad.openSeatCount).toBe(1);
    expect(quad.model.riders.filter(r => r.root.visible).length).toBe(1);

    // Co-op teammate boards Seat 1 (rear pillion passenger): BOTH riders are visibly seated on the Quad!
    quad.setSeatOccupant(1, 'coop-p2', '#ffaa2b');
    expect(quad.occupiedSeatCount).toBe(2);
    expect(quad.openSeatCount).toBe(0);
    expect(quad.model.riders.filter(r => r.root.visible).length).toBe(2);

    // Toggle to 1P camera: hides ONLY the local driver mesh, NEVER the co-op passenger!
    h.justPressed.add('slide');
    quad.update(0.016);
    h.justPressed.clear();
    const driverRig = quad.model.riders.find(r => r.seatIndex === 0)!;
    const passengerRig = quad.model.riders.find(r => r.seatIndex === 1)!;
    expect(driverRig.root.visible).toBe(false);
    expect(passengerRig.root.visible).toBe(true);

    quad.exit(false);
    expect(driverRig.root.visible).toBe(false);
    expect(passengerRig.root.visible).toBe(true);
    quad.dispose();
  });

  it('upgrades all 13 vehicle models to PBR textured materials with valid box-projected UVs (no flat untextured solid)', () => {
    const mats = makeMaterials();
    for (const id of DRIVE_VEHICLE_ORDER) {
      const rig = buildVehicleModel(id, mats);
      expect(rig.meshes.length, `${id} should have meshes`).toBeGreaterThan(0);
      let pbrMeshCount = 0;
      for (const obj of rig.meshes) {
        const mesh = obj as THREE.Mesh;
        expect(mesh.material, `${id} should not use untextured flat ModelMaterials.solid`).not.toBe(mats.solid);
        if (mesh.material instanceof THREE.MeshStandardMaterial) {
          pbrMeshCount++;
          expect(mesh.geometry.getAttribute('uv'), `${id} PBR mesh must have UVs`).toBeDefined();
        }
      }
      expect(pbrMeshCount, `${id} should contain PBR textured meshes`).toBeGreaterThan(0);
    }
  });

  it('F-22 Raptor delivers stealth air-superiority agility, AA Lead Pips, AIM-9X/AIM-120D modes, and [Q] Cobra thrust-vectoring airbrake', () => {
    const def = DRIVE_VEHICLES.raptor;
    expect(def.stealth).toBe(true);
    expect(def.maxSpeed).toBeGreaterThan(DRIVE_VEHICLES.hornet.maxSpeed);
    expect(def.turnRate).toBeGreaterThan(DRIVE_VEHICLES.hornet.turnRate);

    const h = makeDriveHarness();
    const raptor = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'raptor', new THREE.Vector3(0, 50, 0), 0);
    expect(raptor.model.nozzles?.length).toBe(2);
    expect(raptor.board(0)).toBe(true);
    raptor.phys.position.set(0, 50, 0);
    raptor.phys.velocity.set(0, 0, 96);

    // Add an airborne target -> Fighter HUD computes live AA Lead Pip!
    h.radarTargets.push({
      id: 88,
      kind: 'chopper',
      label: 'HOSTILE FIGHTER',
      position: new THREE.Vector3(0, 52, 85),
      velocity: new THREE.Vector3(24, 0, 0),
      airborne: true,
    });
    raptor.update(1 / 30);
    const hud = (h.seats.seat as { vehicleHud?: { leadPips: readonly (readonly [number, number, number])[]; vtolMode: boolean } })?.vehicleHud;
    expect(hud?.leadPips.length).toBe(1);
    expect(hud!.leadPips[0]![0]).toBeGreaterThan(1.5);

    // Cycle [R] AIM-9X -> AIM-120D AMRAAM.
    h.justPressed.add('reload');
    raptor.update(1 / 30);
    h.justPressed.clear();
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('AMRAAM'), expect.any(String));

    // Trigger [Q] Cobra maneuver -> activates cobraTimer, intercepts enemy missiles, rapidly bleeds speed, and deflects 2D vector nozzles!
    const preCobraSpeed = raptor.speed;
    h.justPressed.add('stim');
    raptor.update(1 / 30);
    h.justPressed.clear();
    expect(raptor.phys.cobraTimer).toBeGreaterThan(1.5);
    expect(h.interceptEnemyProjectiles).toHaveBeenCalled();

    h.held.add('right');
    for (let i = 0; i < 20; i++) raptor.update(1 / 30);
    expect(raptor.speed).toBeLessThan(preCobraSpeed - 18);
    expect(Math.abs(raptor.phys.nozzleDeflect)).toBeGreaterThan(0.1);
    raptor.dispose();
  });

  it('F/A-18E Super Hornet bridges Harrier and Raptor agility, computes AA Lead Pips, and cycles all 4 multi-role carrier stores', () => {
    expect(DRIVE_VEHICLES.hornet.turnRate).toBeGreaterThan(DRIVE_VEHICLES.harrier.turnRate);
    expect(DRIVE_VEHICLES.hornet.turnRate).toBeLessThan(DRIVE_VEHICLES.raptor.turnRate);

    const h = makeDriveHarness();
    const hornet = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'hornet', new THREE.Vector3(0, 42, 0), 0);
    expect(hornet.board(0)).toBe(true);
    hornet.phys.position.set(0, 42, 0);
    hornet.phys.velocity.set(0, 0, 70);

    // AA Lead Pips active on Hornet Fighter HUD.
    h.radarTargets.push({
      id: 91,
      kind: 'chopper',
      label: 'ENEMY GUNSHIP',
      position: new THREE.Vector3(0, 44, 70),
      velocity: new THREE.Vector3(-18, 0, 0),
      airborne: true,
    });
    hornet.update(1 / 30);
    const hud = (h.seats.seat as { vehicleHud?: { leadPips: readonly (readonly [number, number, number])[] } })?.vehicleHud;
    expect(hud?.leadPips.length).toBe(1);

    // Cycle [R] through AGM-65E MAVERICK -> MK-82 500LB JDAM -> ZUNI 127MM ROCKETS -> AIM-9 / AMRAAM.
    h.justPressed.add('reload');
    hornet.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('MAVERICK'), expect.any(String));
    hornet.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('MK-82'), expect.any(String));
    hornet.update(1 / 30);
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('ZUNI'), expect.any(String));
    h.justPressed.clear();

    // [Q] IR Flares countermeasure intercepts incoming missiles.
    h.justPressed.add('stim');
    hornet.update(1 / 30);
    expect(hornet.isCountermeasureActive).toBe(true);
    expect(h.interceptEnemyProjectiles).toHaveBeenCalled();
    hornet.dispose();
  });

  it('B-1 Lancer sweeps variable-geometry wings with speed, triggers [Q] Dump-and-Burn torch, fires ventral Vulcan, and drops Snake-Eye chute & CBU-87 cluster bombs', () => {
    const h = makeDriveHarness();
    const lancer = new DriveableVehicle(h.ctx, h.materials, h.seats, vi.fn(), 'lancer', new THREE.Vector3(0, 36, -85), 0);
    expect(lancer.model.wingsLeft).toBeDefined();
    expect(lancer.model.wingsRight).toBeDefined();
    expect(lancer.model.dumpBurnGlow).toBeDefined();
    expect(lancer.board(0)).toBe(true);

    // Low speed -> wings stay extended forward; high supersonic speed -> wings sweep symmetrically back!
    lancer.phys.position.set(0, 36, -85);
    lancer.phys.velocity.set(0, 0, 12);
    lancer.update(1 / 30);
    const lowSweep = lancer.phys.wingSweep;

    h.held.add('forward');
    h.held.add('dash');
    for (let i = 0; i < 38; i++) lancer.update(1 / 30);
    expect(lancer.phys.wingSweep).toBeGreaterThan(lowSweep + 0.35);
    expect(lancer.model.wingsLeft!.rotation.y).toBeGreaterThan(0.25);
    expect(lancer.model.wingsRight!.rotation.y).toBeLessThan(-0.25);

    // Primary LMB fires the ventral 20mm Vulcan gun!
    h.held.add('fire');
    lancer.update(1 / 30);
    h.held.delete('fire');
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'lancer_cannon' }));

    // Secondary RMB drops MK-82 Snake-Eye retarded chute bomb with chute: true & CCIP SNAKE-EYE label!
    const seat = h.seats.seat as { vehicleHud?: { ccipLabel?: string } };
    expect(seat.vehicleHud?.ccipLabel).toBe('CCIP SNAKE-EYE');
    h.held.add('aim');
    lancer.update(1 / 30);
    h.held.delete('aim');
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'lancer_chute', bomb: true, chute: true }));

    // Cycle [R] to CBU-87 Cluster Bombs and drop with cluster: true!
    h.held.clear();
    h.justPressed.add('reload');
    lancer.update(1 / 30);
    h.justPressed.clear();
    expect(h.feed).toHaveBeenCalledWith(expect.stringContaining('CLUSTER'), expect.any(String));
    for (let i = 0; i < 15; i++) lancer.update(1 / 30);
    h.held.add('aim');
    lancer.update(1 / 30);
    h.held.delete('aim');
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'lancer_cluster', bomb: true, cluster: true }));

    // Trigger [Q] Dump-and-Burn -> ignites flaming tailcone torch!
    h.justPressed.add('stim');
    lancer.update(1 / 30);
    h.justPressed.clear();
    expect(lancer.phys.dumpBurnTimer).toBeGreaterThan(2.5);
    expect(lancer.model.dumpBurnGlow!.length).toBeGreaterThan(0);
    expect(lancer.model.dumpBurnGlow!.every(g => g.visible)).toBe(true);
    lancer.dispose();

    // Verify Projectiles applies Snake-Eye horizontal air drag and renders 3D drag chute canopy + shroud lines!
    const startLoop = vi.fn(() => ({ alive: true, setPosition: vi.fn(), setPitch: vi.fn(), setVolume: vi.fn(), stop: vi.fn() }));
    const projCtx = {
      render: { scene: new THREE.Scene() },
      time: { elapsed: 0, realDt: 0.05 },
      physics: { raycast: () => null },
      enemies: { raycast: () => null, nearby: () => [], vehicles: undefined },
      fx: { smoke: vi.fn(), ring: vi.fn(), sparks: vi.fn(), impact: vi.fn() },
      audio: { play: vi.fn(), startLoop },
    } as unknown as Ctx;
    const projectiles = new Projectiles(projCtx, { watching: 0, explode: vi.fn(), napalmBurst: vi.fn() } as unknown as Combat);
    projectiles.init();

    projectiles.spawn({
      origin: new THREE.Vector3(0, 60, 0),
      velocity: new THREE.Vector3(0, -3.5, 65),
      kind: 'shell',
      team: 'player',
      damage: 1100,
      source: 'lancer_snakeeye',
      gravity: 28,
      lifetime: 10,
      trail: 'none',
      size: 1.15,
      bomb: true,
      chute: true,
    });
    for (let i = 0; i < 20; i++) projectiles.update(0.05);
    const activeChute = (projectiles as unknown as { active: { velocity: THREE.Vector3 }[] }).active[0]!;
    // Horizontal airspeed drastically decelerates after chute pops open!
    expect(activeChute.velocity.z).toBeLessThan(20);
    expect(activeChute.velocity.y).toBeGreaterThanOrEqual(-26.1);

    const layers = (projectiles.visuals as unknown as { layers: Record<string, { count: number }> }).layers;
    expect(layers.bombChuteCanopy!.count).toBe(1);
    expect(layers.bombChuteLines!.count).toBe(1);
    projectiles.clear();
  });

  it('routes vehicle bullet/minor hits, explosive/major hits, and bumps/crashes to distinct 2D/3D damage audio', () => {
    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, makeMaterials(), h.seats, h.setHolstered);
    const v = mgr.spawn('jackal', new THREE.Vector3(0, 0, 0), 0);
    v.board(0);
    h.audioPlay.mockClear();

    // 1. Bullet hit while occupied -> 2D veh_hit_light (no spatial position so it cuts through engine noise).
    const intercept = h.ctx.player.interceptor as ((d: { amount: number; type: string; source: string; from?: THREE.Vector3 }) => boolean) | null;
    expect(intercept).toBeTruthy();
    intercept!({ amount: 14, type: 'bullet', source: 'rifle', from: new THREE.Vector3(0, 1, 20) });
    const lightCall = h.audioPlay.mock.calls.find(([id]) => id === 'veh_hit_light');
    expect(lightCall).toBeTruthy();
    expect(lightCall?.[1]?.position).toBeUndefined();

    // 2. Explosive / missile hit while occupied -> 2D veh_hit_heavy.
    h.audioPlay.mockClear();
    intercept!({ amount: 60, type: 'explosive', source: 'enemy_rocket', from: new THREE.Vector3(0, 1, 20) });
    const heavyCall = h.audioPlay.mock.calls.find(([id]) => id === 'veh_hit_heavy');
    expect(heavyCall).toBeTruthy();
    expect(heavyCall?.[1]?.position).toBeUndefined();

    // 3. dogfight:damage_player_jet honors explicit heavy: false (gunfire) vs heavy: true (Fox-2 missile).
    v.update(0.3);
    h.audioPlay.mockClear();
    h.ctx.events.emit('dogfight:damage_player_jet', { amount: 18, from: new THREE.Vector3(0, 50, 80), heavy: false });
    expect(h.audioPlay.mock.calls.some(([id]) => id === 'veh_hit_light')).toBe(true);
    expect(h.audioPlay.mock.calls.some(([id]) => id === 'veh_hit_heavy')).toBe(false);

    v.update(0.3);
    h.audioPlay.mockClear();
    h.ctx.events.emit('dogfight:damage_player_jet', { amount: 28, from: new THREE.Vector3(0, 50, 80), heavy: true });
    expect(h.audioPlay.mock.calls.some(([id]) => id === 'veh_hit_heavy')).toBe(true);

    // 4. Minor wall bump (crashImpact 7..25) -> 2D veh_hit_light, no self-damage.
    const hpBeforeBump = v.health;
    v.update(0.5);
    h.audioPlay.mockClear();
    v.phys.crashImpact = 14;
    (v as unknown as { stepCrashAndRam(dt: number, occupied: boolean): void }).stepCrashAndRam(1 / 30, true);
    expect(v.health).toBe(hpBeforeBump);
    expect(h.audioPlay.mock.calls.filter(([id]) => id === 'veh_hit_light').length).toBe(1);

    // 5. High-speed wall crash (crashImpact > 25) -> exactly one 2D veh_hit_heavy (no double-trigger via absorbDamage).
    v.update(0.6);
    h.audioPlay.mockClear();
    v.phys.crashImpact = 32;
    (v as unknown as { stepCrashAndRam(dt: number, occupied: boolean): void }).stepCrashAndRam(1 / 30, true);
    const heavyCrashCalls = h.audioPlay.mock.calls.filter(([id]) => id === 'veh_hit_heavy');
    expect(heavyCrashCalls.length).toBe(1);
    expect(heavyCrashCalls[0]?.[1]?.position).toBeUndefined();
    expect(v.health).toBeLessThan(hpBeforeBump);

    // 6. Unmanned / parked vehicle hit -> 3D positional audio.
    v.exit(true);
    v.update(0.3);
    h.audioPlay.mockClear();
    v.absorbDamage(15, new THREE.Vector3(0, 1, 10), false, 'light');
    const parkedCall = h.audioPlay.mock.calls.find(([id]) => id === 'veh_hit_light');
    expect(parkedCall).toBeTruthy();
    expect(parkedCall?.[1]?.position).toBeDefined();

    mgr.clear();
  });

  it('wires aircraft missiles to aircraft_missile_fire + prominent volumetric missile smoke trails', () => {
    // Verify catalog entries for all new vehicle & aircraft missile sounds.
    expect(lookup('veh_hit_light')?.files?.length).toBe(10);
    expect(lookup('veh_hit_heavy')?.files?.length).toBe(3);
    expect(lookup('aircraft_missile_fire')?.file).toBe('vehicles/aircraft_missile_fire.mp3');

    // Verify all aircraft homing missile weapon modes use aircraft_missile_fire, while Aegis ground ATGM keeps rocket_fire.
    expect(DRIVE_VEHICLES.kestrel.seats[1]?.secondary?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.harrier.seats[0]?.secondary?.thirdMode?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.warthog.seats[0]?.secondary?.thirdMode?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.raptor.seats[0]?.secondary?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.raptor.seats[0]?.secondary?.altMode?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.hornet.seats[0]?.secondary?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.hornet.seats[0]?.secondary?.altMode?.audio).toBe('aircraft_missile_fire');
    expect(DRIVE_VEHICLES.aegis.seats[1]?.secondary?.audio).toBe('rocket_fire');

    // Fire a Raptor Sidewinder -> spawns with trail: 'missile' and plays aircraft_missile_fire at cockpit-audible 0.95 volume.
    const h = makeDriveHarness();
    const raptor = new DriveableVehicle(h.ctx, makeMaterials(), h.seats, h.setHolstered, 'raptor', new THREE.Vector3(0, 60, 0), 0);
    raptor.board(0);
    h.audioPlay.mockClear();
    h.spawnProjectile.mockClear();
    h.held.add('aim');
    raptor.update(1 / 30);
    h.held.delete('aim');
    expect(h.spawnProjectile).toHaveBeenCalledWith(expect.objectContaining({ source: 'raptor_atgm', trail: 'missile' }));
    expect(h.audioPlay).toHaveBeenCalledWith('aircraft_missile_fire', expect.objectContaining({ volume: 0.95 }));
    raptor.dispose();

    // Verify Projectiles 'missile' trail emits volumetric lit smoke billows (size > 1.2) along distance steps.
    const smokeSpy = vi.fn();
    const sparksSpy = vi.fn();
    const projCtx = {
      render: { scene: new THREE.Scene() },
      time: { elapsed: 0, realDt: 0.05 },
      physics: { raycast: () => null },
      enemies: { raycast: () => null, query: () => 0, nearby: () => [], vehicles: undefined },
      fx: { smoke: smokeSpy, ring: vi.fn(), sparks: sparksSpy, impact: vi.fn() },
      audio: { play: vi.fn(), startLoop: vi.fn() },
    } as unknown as Ctx;
    const projectiles = new Projectiles(projCtx, { watching: 0, explode: vi.fn(), napalmBurst: vi.fn() } as unknown as Combat);
    projectiles.init();
    projectiles.spawn({
      origin: new THREE.Vector3(0, 80, 0),
      velocity: new THREE.Vector3(0, 0, 170),
      kind: 'rocket',
      team: 'player',
      damage: 480,
      source: 'raptor_atgm',
      lifetime: 5,
      trail: 'missile',
    });
    for (let i = 0; i < 6; i++) projectiles.update(0.05);
    const volumetricCalls = smokeSpy.mock.calls.filter((call) => typeof call[2] === 'number' && call[2] > 1.2);
    expect(volumetricCalls.length).toBeGreaterThanOrEqual(8);
    expect(sparksSpy).toHaveBeenCalled();
    projectiles.clear();
  });

  it('plays veh_destroyed (2D when piloted, 3D when unmanned) on total vehicle destruction', () => {
    const def = lookup('veh_destroyed');
    expect(def?.files?.length).toBe(4);
    expect(def?.fallback).toBe('vehicle_explode');
    expect(def?.critical).toBe(false);

    const h = makeDriveHarness();
    const mgr = new DriveableManager(h.ctx, h.materials, h.seats, h.setHolstered);

    // 1. Occupied player vehicle destroyed -> 2D veh_destroyed (no position) so it cuts through combat chaos.
    const piloted = mgr.spawn('jackal', new THREE.Vector3(0, 0, 10), 0);
    piloted.board(0);
    h.audioPlay.mockClear();
    piloted.absorbDamage(9999, new THREE.Vector3(0, 1, 10), true, 'heavy');
    expect(piloted.alive).toBe(false);
    const pilotedCall = h.audioPlay.mock.calls.find(([id]) => id === 'veh_destroyed');
    expect(pilotedCall).toBeTruthy();
    expect(pilotedCall?.[1]?.position).toBeUndefined();

    // 2. Unmanned vehicle destroyed -> 3D positional veh_destroyed.
    const unmanned = mgr.spawn('jackal', new THREE.Vector3(24, 0, 10), 0);
    h.audioPlay.mockClear();
    unmanned.absorbDamage(9999, new THREE.Vector3(24, 1, 10), true, 'heavy');
    expect(unmanned.alive).toBe(false);
    const unmannedCall = h.audioPlay.mock.calls.find(([id]) => id === 'veh_destroyed');
    expect(unmannedCall).toBeTruthy();
    expect(unmannedCall?.[1]?.position).toBeDefined();

    mgr.clear();
  });

  it('Raptor [G] Maneuver Mode unlocks 360-degree helical corkscrew rolls while Hornet stays bank-clamped', () => {
    const h = makeDriveHarness();
    const raptor = new DriveableVehicle(h.ctx, h.materials, h.seats, h.setHolstered, 'raptor', new THREE.Vector3(0, 80, 0), 0);
    raptor.board(0);
    // Enter Mach jet mode
    raptor.phys.vtolMode = false;
    raptor.phys.speed = 68;
    raptor.phys.velocity.set(0, 0, 68);

    // Toggle [G] ('grenade') Maneuver Mode ON
    h.justPressed.add('grenade');
    raptor.update(1 / 30);
    h.justPressed.clear();
    expect(raptor.phys.maneuverMode).toBe(true);

    // Hold roll-right ('right') for 0.8s -> rolls well past standard bank limit (1.28 rad) and displaces laterally/vertically via corkscrew!
    h.held.add('right');
    let exceededBank = false;
    let maxRollAbs = 0;
    for (let i = 0; i < 24; i++) {
      raptor.update(1 / 30);
      maxRollAbs = Math.max(maxRollAbs, Math.abs(raptor.phys.roll));
      if (Math.abs(raptor.phys.roll) > 1.28 + 0.35) exceededBank = true;
    }
    expect(exceededBank).toBe(true);
    expect(maxRollAbs).toBeGreaterThan(1.65);
    expect(raptor.phys.corkscrewPhase).toBeGreaterThan(0.2);
    raptor.dispose();

    // Non-Raptor jet (Hornet) must NOT toggle Maneuver Mode and stays clamped within standard bank limit!
    h.held.clear();
    const hornet = new DriveableVehicle(h.ctx, h.materials, h.seats, h.setHolstered, 'hornet', new THREE.Vector3(0, 80, 0), 0);
    hornet.board(0);
    hornet.phys.vtolMode = false;
    hornet.phys.speed = 62;
    hornet.phys.velocity.set(0, 0, 62);
    h.justPressed.add('grenade');
    hornet.update(1 / 30);
    h.justPressed.clear();
    expect(hornet.phys.maneuverMode).toBe(false);

    h.held.add('right');
    for (let i = 0; i < 24; i++) {
      hornet.update(1 / 30);
      expect(Math.abs(hornet.phys.roll)).toBeLessThanOrEqual(1.28 + 0.05);
    }
    hornet.dispose();
  });

  it('applies 1:1 360-degree camera roll and hides exterior body in 1P aircraft seats, while keeping 3P roll bounded and weapons non-positional', () => {
    const h = makeDriveHarness();
    const raptor = new DriveableVehicle(h.ctx, h.materials, h.seats, h.setHolstered, 'raptor', new THREE.Vector3(0, 90, 0), 0);
    raptor.board(0);
    raptor.phys.vtolMode = false;
    raptor.phys.maneuverMode = true;
    raptor.phys.roll = Math.PI * 0.85; // nearly inverted!

    // Default 3P mode: exterior body visible, camera roll bounded to +-0.22 via sin(roll).
    raptor.update(1 / 30);
    expect(raptor.model.body.visible).toBe(true);
    const seat3p = h.seats.seat as { view?: { roll?: number }; vehicleHud?: { maneuverMode?: boolean } };
    expect(Math.abs(seat3p?.view?.roll ?? 0)).toBeLessThanOrEqual(0.23);
    expect(seat3p?.vehicleHud?.maneuverMode).toBe(true);

    // Firing primary cannon in 3P while occupied must play 2D (no spatial position attenuation) matching 1P volume!
    h.audioPlay.mockClear();
    h.held.add('fire');
    raptor.update(1 / 30);
    h.held.delete('fire');
    const gunCall = h.audioPlay.mock.calls.find(([id]) => id === DRIVE_VEHICLES.raptor.seats[0]!.primary!.audio);
    expect(gunCall).toBeTruthy();
    expect(gunCall?.[1]?.position).toBeUndefined();

    // Switch to 1P cockpit camera via [C] key: exterior body hides to prevent clipping, view rolls 1:1 with airframe!
    raptor.phys.roll = Math.PI * 0.85;
    (raptor as unknown as { keyCPressed: boolean }).keyCPressed = true;
    raptor.update(1 / 30);
    expect(raptor.model.body.visible).toBe(false);
    const seat1p = h.seats.seat as { view?: { roll?: number } };
    expect(seat1p?.view?.roll).toBeCloseTo(-raptor.phys.roll, 2);

    raptor.dispose();
  });
});




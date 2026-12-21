/** Section 17 as arithmetic, and how the machines move. No renderer: the armour rules and the driver are plain numbers. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MissionRunner } from '../../campaign/runner';
import { FakeHost } from '../../campaign/testkit';
import type { Mission } from '../../campaign/types';
import { wrapAngle } from '../../core/math';
import { FlightPath, type FlightMark } from '../../vehicles/flight';
import { TUNING, WEAPONS } from '../../weapons/data';
import { moddedDef } from '../../weapons/mods';
import { bulletDamage, directDamage, splashDamage, THERMITE_SEAR_GAP } from './armour';
import { CHOPPER, HUMVEE, SOFT_FIRE_AT, TANK, TRUCK, type GroundDef, type PartDef, type VehicleDef } from './data';
import { Driver, type RoutePoint } from './drive';
import { VehicleSystem } from './index';
import { GroundVehicle } from './ground';
import { Vehicle, type PartState } from './vehicle';

const part = (def: VehicleDef, id: string): PartDef => def.parts.find(p => p.id === id)!;
const ROCKET = WEAPONS.rocket.damage;
const CANNON = WEAPONS.autocannon.damage;

describe('armour', () => {
  it('bullets do nothing to a tank, wherever they land', () => {
    for (const p of TANK.parts) {
      expect(bulletDamage(TANK, p, 420, 'lance')).toBe(0);
      expect(bulletDamage(TANK, p, 13, 'door_gun')).toBe(0);
    }
  });

  it('crushes soft hulls on foot and folds the tank under the landing foot even when its roof is above the road', () => {
    const hull = (def: GroundDef, x: number) => Object.assign(Object.create(GroundVehicle.prototype), {
      def, alive: true, position: new THREE.Vector3(x, 0, 0), drive: { yaw: 0 },
      model: { root: new THREE.Group() }, take: vi.fn(),
    });
    const tank = hull(TANK, 0), other = hull(TANK, 6), truck = hull(TRUCK, 0);
    const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
      live: [tank, other, truck], wrecks: [], colliders: new Map([[93, { owner: tank }]]),
    });
    const at = new THREE.Vector3();
    const pad = { halfWidth: 1.62, halfLength: 1.62 };
    sys.crushUnderTracks(at, 0, { ...pad, frame: 'step' });
    expect(truck.take).toHaveBeenCalledOnce();
    expect(tank.take).not.toHaveBeenCalled();
    at.y = TANK.roof;
    expect(sys.crushUnderTracks(at, 0, { ...pad, frame: 'stomp', support: 94 })).toBe(false);
    expect(sys.crushUnderTracks(at, 0, { ...pad, frame: 'stomp', support: 93 })).toBe(true);
    expect(tank.take).toHaveBeenCalledWith(Infinity, null, 'frame_stomp', tank.position);
    expect(other.take).not.toHaveBeenCalled();
  });

  it('drives a stake through the contacted tank and leaves a fresh hull able to fight', () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(3, 2, 6), new THREE.MeshStandardMaterial()));
    let hp = TANK.health;
    const take = vi.fn((damage: number) => { hp -= damage; });
    const tank = Object.assign(Object.create(GroundVehicle.prototype), {
      def: TANK, alive: true, model: { root }, take, stagger: vi.fn(), launch: new THREE.Vector3(), drive: { speed: 8 },
    });
    const plate = { def: part(TANK, 'hull'), owner: tank };
    const hitMarker = vi.fn();
    const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
      ctx: { hud: { hitMarker }, audio: { play: vi.fn() } }, colliders: new Map([[42, plate]]),
    });
    const collider = { handle: 42 } as import('@dimforge/rapier3d-compat').Collider;
    const at = new THREE.Vector3(0, 0, 3), dir = new THREE.Vector3(0, 0, -1);
    expect(sys.frameStake(collider, at, dir, 1840, true)).toBe(true);
    expect(take).toHaveBeenCalledOnce();
    expect(hp).toBeCloseTo(337.6);
    expect(hitMarker).toHaveBeenCalledWith('armorThrough');
    expect(root.getObjectByName('stake.entry')).toBeDefined();
    expect(root.getObjectByName('stake.exit')).toBeDefined();
    expect(tank.launch.z).toBeLessThan(0);
    expect(tank.drive.speed).toBe(0);
  });

  it('carries uppercut lift into a newly wrecked truck exactly once', () => {
    const wreck = { root: new THREE.Group(), halfLength: 2, toss: vi.fn() };
    const wrecks: typeof wreck[] = [];
    const truck = Object.assign(Object.create(GroundVehicle.prototype), {
      def: TRUCK, alive: true, nearest(_at: THREE.Vector3, out: { distance: number }) { out.distance = 1; },
      take() { truck.alive = false; wrecks.push(wreck); },
    });
    const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
      live: [truck], wrecks, extras: [],
    });
    sys.frameBlow(new THREE.Vector3(), 3, 400, new THREE.Vector3(0, 0.9, -0.43), 'frame_backhand');
    expect(wreck.toss).toHaveBeenCalledOnce();
    expect(wreck.toss.mock.calls[0]![0].y).toBeGreaterThan(13);
  });

  it('a piercing wave damages each ground vehicle only once across successive contacts', () => {
    const take = vi.fn();
    const tank = Object.assign(Object.create(GroundVehicle.prototype), {
      uid: 1, alive: true, def: TANK, take,
      nearest(_at: THREE.Vector3, out: { distance: number }) { out.distance = 1; },
    });
    const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
      live: [tank], wrecks: [], extras: [],
    });
    const struck = new Set<number>();
    for (let i = 0; i < 12; i++) sys.frameBlow(new THREE.Vector3(), 2, 420, null, 'frame_sword_wave', struck);
    expect(take).toHaveBeenCalledOnce();
  });

  it('bullets do nothing to a chopper, except the door gun on its thin skin', () => {
    for (const p of CHOPPER.parts) expect(bulletDamage(CHOPPER, p, 25, 'smg')).toBe(0);
    expect(bulletDamage(CHOPPER, part(CHOPPER, 'tail'), 13, 'door_gun')).toBeGreaterThan(0);
    expect(bulletDamage(CHOPPER, part(CHOPPER, 'body'), 13, 'door_gun')).toBe(0);
  });

  it('the Sabot goes through armour anywhere, but a tank still takes a pile of darts', () => {
    const SABOT = WEAPONS.sabot.damage;
    const darts = (def: VehicleDef, id: string): number => Math.ceil(def.health / bulletDamage(def, part(def, id), SABOT, 'sabot'));
    for (const p of [...TANK.parts, ...CHOPPER.parts]) expect(bulletDamage(TANK, p, SABOT, 'sabot')).toBeGreaterThan(0);
    expect(darts(TANK, 'hull')).toBeGreaterThanOrEqual(15);
    expect(darts(CHOPPER, 'body')).toBeGreaterThanOrEqual(10);
    // A track is a pool of its own, and a few darts break it.
    const track = part(TANK, 'trackLeft');
    expect(Math.ceil(track.pool / bulletDamage(TANK, track, SABOT, 'sabot'))).toBeLessThanOrEqual(5);
  });

  it('the AUGER 20 mm anti-tank round pierces tank and attack helicopter armour, while its spall fragments bounce', () => {
    const AUGER = WEAPONS.auger.bossDamage!;
    const TUNGSTEN = moddedDef('auger', new Set(['augerTungsten'])).bossDamage!;
    const shots = (def: VehicleDef, id: string, dmg = AUGER): number =>
      Math.ceil(def.health / bulletDamage(def, part(def, id), dmg, 'auger'));
    for (const p of TANK.parts) {
      expect(bulletDamage(TANK, p, AUGER, 'auger')).toBeGreaterThan(0);
      expect(bulletDamage(TANK, p, 30, 'auger_spall')).toBe(0);
    }
    for (const p of CHOPPER.parts) {
      expect(bulletDamage(CHOPPER, p, AUGER, 'auger')).toBeGreaterThan(0);
      expect(bulletDamage(CHOPPER, p, 30, 'auger_spall')).toBe(0);
    }
    // Tank (1000 HP): 8 base / 7 Tungsten on hull, 5 / 4 on engine, 2 on a track.
    expect(shots(TANK, 'hull')).toBe(8);
    expect(shots(TANK, 'hull', TUNGSTEN)).toBe(7);
    expect(shots(TANK, 'engine')).toBe(5);
    expect(shots(TANK, 'engine', TUNGSTEN)).toBe(4);
    expect(Math.ceil(part(TANK, 'trackLeft').pool / bulletDamage(TANK, part(TANK, 'trackLeft'), AUGER, 'auger'))).toBe(2);
    // Attack helicopter (620 HP): 5 base / 4 Tungsten on body, 3 on cockpit, 2 on tail, 4 on rotor.
    expect(shots(CHOPPER, 'body')).toBe(5);
    expect(shots(CHOPPER, 'body', TUNGSTEN)).toBe(4);
    expect(shots(CHOPPER, 'cockpit')).toBe(3);
    expect(Math.ceil(part(CHOPPER, 'tail').pool / bulletDamage(CHOPPER, part(CHOPPER, 'tail'), AUGER, 'auger'))).toBe(2);
    expect(Math.ceil(part(CHOPPER, 'rotor').pool / bulletDamage(CHOPPER, part(CHOPPER, 'rotor'), AUGER, 'auger'))).toBe(4);
    // Soft-skins still take spall fragments.
    expect(bulletDamage(HUMVEE, part(HUMVEE, 'cab'), 30, 'auger_spall')).toBeGreaterThan(0);
  });

  it('VehicleSystem.shot gives the AUGER weak-point hits and piercing markers on tanks and choppers, never on spall', () => {
    const hitMarker = vi.fn(), play = vi.fn(), callout = vi.fn();
    const makeSys = (def: VehicleDef, partId: string) => {
      const take = vi.fn();
      const v = {
        alive: true, def, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), turretYaw: 0,
        take,
        weakAt(ps: PartState, pt: THREE.Vector3) {
          return Vehicle.prototype.weakAt.call(this as unknown as Vehicle, ps, pt);
        },
      };
      const ps = { def: part(def, partId), owner: v } as unknown as PartState;
      const collider = { handle: 42 } as unknown as import('@dimforge/rapier3d-compat').Collider;
      const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
        ctx: { time: { elapsed: 1 }, coop: null, hud: { hitMarker }, audio: { play } },
        colliders: new Map([[42, ps]]),
        extras: [],
        callout,
      });
      return { sys, collider, take };
    };
    const AUGER = WEAPONS.auger.bossDamage!;

    // Plain tank hull shot: 130 dmg, armorThrough marker, sabot_on_vehicle sound.
    const hull = makeSys(TANK, 'hull');
    expect(hull.sys.shot(hull.collider, new THREE.Vector3(0, 1.3, 2), AUGER, 'auger')).toBe(true);
    expect(hull.take.mock.calls[0]![0]).toBeCloseTo(130, 5);
    expect(hitMarker).toHaveBeenLastCalledWith('armorThrough');
    expect(play).toHaveBeenCalledWith('sabot_on_vehicle', expect.any(Object));

    // Tank roof hatch weak point: 500 dmg (2 hits to kill), armorBroken marker, THROUGH THE HATCH callout.
    const roof = makeSys(TANK, 'turret');
    expect(roof.sys.shot(roof.collider, new THREE.Vector3(0, 3.01, -0.3), AUGER, 'auger')).toBe(true);
    expect(roof.take.mock.calls[0]![0]).toBeCloseTo(500, 5);
    expect(hitMarker).toHaveBeenLastCalledWith('armorBroken');
    expect(callout).toHaveBeenLastCalledWith(expect.any(THREE.Vector3), 'THROUGH THE HATCH');

    // Attack helicopter pilot weak point: 620 dmg (1-shot), PILOT DOWN callout.
    const pilot = makeSys(CHOPPER, 'cockpit');
    expect(pilot.sys.shot(pilot.collider, new THREE.Vector3(0.2, 0.35, 4.6), AUGER, 'auger')).toBe(true);
    expect(pilot.take.mock.calls[0]![0]).toBeCloseTo(CHOPPER.health, 5);
    expect(callout).toHaveBeenLastCalledWith(expect.any(THREE.Vector3), 'PILOT DOWN');

    // Spall fragment on pilot glass bounces for 0 and never triggers weak point.
    play.mockClear();
    expect(pilot.sys.shot(pilot.collider, new THREE.Vector3(0.2, 0.35, 4.6), 30, 'auger_spall')).toBe(true);
    expect(pilot.take.mock.calls[1]![0]).toBe(0);
    expect(hitMarker).toHaveBeenLastCalledWith('armor');
    expect(play).not.toHaveBeenCalledWith('vehicle_weak_point');
  });

  it('finds weak points by where a round lands, and the turret ones turn with the turret', () => {
    const at = (def: VehicleDef, turretYaw = 0) => ({ def, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), turretYaw });
    const weak = (def: VehicleDef, partId: string, x: number, y: number, z: number, yaw = 0) =>
      Vehicle.prototype.weakAt.call(at(def, yaw) as unknown as Vehicle, { def: part(def, partId) } as PartState, new THREE.Vector3(x, y, z))?.id ?? null;
    expect(weak(TANK, 'turret', 0, 3.01, -0.3)).toBe('roof');
    // Turned a quarter, the hatch is off to the side of the hull frame, and the old spot is plain roof again.
    expect(weak(TANK, 'turret', 0.3, 3.01, -0.15, Math.PI / 2)).toBe('roof');
    expect(weak(TANK, 'turret', 1.32, 2.6, -0.15)).toBeNull();
    expect(weak(TANK, 'hull', 1.2, 1.94, 0.5)).toBe('ring');
    expect(weak(TANK, 'engine', 0, 1.9, -3.5)).toBe('vents');
    expect(weak(TANK, 'hull', 1.2, 1.3, 2)).toBeNull();
    expect(weak(CHOPPER, 'cockpit', 0.6, 0.4, 4.6)).toBe('pilot');
    expect(weak(CHOPPER, 'tail', 0, 1.2, -6.9)).toBe('tailRotor');
    expect(weak(CHOPPER, 'body', 1, 0, 0.7)).toBeNull();
  });

  it('weak points take what the plan says: rockets 1, 2, 2 and darts 2, 4, 8 on a tank; one dart for a pilot', () => {
    const z = (def: VehicleDef, id: string) => def.weak!.find(w => w.id === id)!;
    const hits = (share: number) => Math.ceil(1 / share - 1e-9);
    expect([hits(z(TANK, 'roof').charge), hits(z(TANK, 'ring').charge), hits(z(TANK, 'vents').charge)]).toEqual([1, 2, 2]);
    expect([hits(z(TANK, 'roof').sabot), hits(z(TANK, 'ring').sabot), hits(z(TANK, 'vents').sabot)]).toEqual([2, 4, 8]);
    expect(hits(z(CHOPPER, 'pilot').sabot)).toBe(1);
    // A dart in the tail rotor takes more than the tail's own pool, so the tail goes.
    expect(z(CHOPPER, 'tailRotor').sabot * CHOPPER.health).toBeGreaterThan(part(CHOPPER, 'tail').pool);
  });

  it('a soft-skin dies to about a magazine or two of gunfire', () => {
    const rounds = (def: GroundDef, id: string): number => def.health / bulletDamage(def, part(def, id), WEAPONS.smg.damage, 'smg');
    expect(rounds(HUMVEE, 'cab')).toBeGreaterThan(20);
    expect(rounds(TRUCK, 'bed')).toBeLessThan(60);
    expect(rounds(TRUCK, 'engine')).toBeLessThan(rounds(TRUCK, 'bed'));
  });

  it('one good rocket puts a soft-skin on fire or kills it outright', () => {
    for (const def of [HUMVEE, TRUCK]) {
      for (const p of def.parts) {
        const dealt = directDamage(def, p, ROCKET, 'rocket', 'rocket') + splashDamage(def, ROCKET, 'rocket', 'rocket');
        expect(def.health - dealt).toBeLessThanOrEqual(def.health * SOFT_FIRE_AT);
      }
    }
  });

  it('a direct rocket does several times what the same rocket does beside it', () => {
    const direct = directDamage(TANK, part(TANK, 'hull'), ROCKET, 'rocket', 'rocket');
    const near = splashDamage(TANK, ROCKET, 'rocket', 'rocket');
    expect(direct / near).toBeGreaterThanOrEqual(4);
  });

  it('a tank takes more than one rocket and fewer than a full launcher', () => {
    const each = directDamage(TANK, part(TANK, 'hull'), ROCKET, 'rocket', 'rocket') + splashDamage(TANK, ROCKET, 'rocket', 'rocket');
    expect(TANK.health / each).toBeGreaterThan(3);
    expect(TANK.health / each).toBeLessThan(WEAPONS.rocket.reserve);
  });

  it('the engine is the soft part, and a rocket on a track breaks it', () => {
    expect(directDamage(TANK, part(TANK, 'engine'), ROCKET, 'rocket', 'rocket')).toBeGreaterThan(directDamage(TANK, part(TANK, 'hull'), ROCKET, 'rocket', 'rocket'));
    const track = part(TANK, 'trackLeft');
    expect(Math.ceil(track.pool / directDamage(TANK, track, ROCKET, 'rocket', 'rocket'))).toBeLessThanOrEqual(2);
  });

  it('a perfect autocannon round into the cockpit ends a chopper, and into the body does not', () => {
    expect(directDamage(CHOPPER, part(CHOPPER, 'cockpit'), CANNON, 'shell', 'autocannon')).toBeGreaterThanOrEqual(CHOPPER.health);
    expect(directDamage(CHOPPER, part(CHOPPER, 'body'), CANNON, 'shell', 'autocannon')).toBeLessThan(CHOPPER.health);
  });

  it('a rocket on the small tail takes it off, the wide rotor takes two, and the Harrow has to work for it', () => {
    const rocket = (id: string): number => directDamage(CHOPPER, part(CHOPPER, id), ROCKET, 'rocket', 'rocket') + splashDamage(CHOPPER, ROCKET, 'rocket', 'rocket');
    expect(rocket('tail')).toBeGreaterThanOrEqual(part(CHOPPER, 'tail').pool);
    expect(rocket('rotor')).toBeLessThan(part(CHOPPER, 'rotor').pool);
    expect(rocket('rotor') * 2).toBeGreaterThanOrEqual(part(CHOPPER, 'rotor').pool);
    expect(directDamage(CHOPPER, part(CHOPPER, 'rotor'), 100, 'shell', 'chopper_cannon')).toBeLessThan(part(CHOPPER, 'rotor').pool / 4);
  });

  it('nothing one-shots a tank by accident, while a direct tandem rocket destroys a tank on any part', () => {
    expect(splashDamage(TANK, Infinity, 'grenade', 'perk')).toBeLessThan(TANK.health);
    expect(splashDamage(TANK, Infinity, 'rocket', 'rocket')).toBeLessThan(TANK.health);
    const tandemAmt = ROCKET * TUNING.rocketTandem.directMult;
    for (const p of TANK.parts) {
      expect(directDamage(TANK, p, tandemAmt, 'rocket', 'rocket_tandem'), p.id).toBeGreaterThanOrEqual(TANK.health);
    }
    // Splash alone from a missed tandem rocket does not one-shot a tank.
    expect(splashDamage(TANK, ROCKET, 'rocket', 'rocket_tandem')).toBeLessThan(TANK.health);
    // Airborne chopper keeps regular shaped-charge math (not in TANDEM_ARMOUR_KILL).
    expect(directDamage(CHOPPER, part(CHOPPER, 'body'), tandemAmt, 'rocket', 'rocket_tandem')).toBeLessThan(CHOPPER.health);
  });

  it('Frame flak and rotary airburst deal 0 to armoured tanks, and airburst deals 0.35x to soft-skins', () => {
    for (const p of TANK.parts) {
      expect(bulletDamage(TANK, p, 120, 'frame_flak')).toBe(0);
      expect(directDamage(TANK, p, 120, 'shell', 'frame_flak')).toBe(0);
      expect(bulletDamage(TANK, p, 58, 'frame_rotary_airburst')).toBe(0);
      expect(directDamage(TANK, p, 58, 'shell', 'frame_rotary_airburst')).toBe(0);
    }
    expect(splashDamage(TANK, 120, 'shell', 'frame_flak')).toBe(0);
    expect(splashDamage(TANK, 58, 'shell', 'frame_rotary_airburst')).toBe(0);
    // Soft-skin vehicles take 0.35x from rotary airburst compared to an unscaled shell of the same base damage.
    const humveeBase = splashDamage(HUMVEE, 58, 'shell', 'frame_40mm');
    const humveeAirburst = splashDamage(HUMVEE, 58, 'shell', 'frame_rotary_airburst');
    expect(humveeAirburst).toBeCloseTo(humveeBase * 0.35, 3);
    const truckBase = directDamage(TRUCK, part(TRUCK, 'cab'), 58, 'shell', 'frame_40mm');
    const truckAirburst = directDamage(TRUCK, part(TRUCK, 'cab'), 58, 'shell', 'frame_rotary_airburst');
    expect(truckAirburst).toBeCloseTo(truckBase * 0.35, 3);
  });

  it('40 mm HE barely scratches a tank (0.18x) while 40 mm AP punches hard (1.9x) and 105 mm Howitzer obliterates armour (3.4x)', () => {
    const heTank = splashDamage(TANK, 180, 'shell', 'frame_40mm');
    const apTank = splashDamage(TANK, 180, 'shell', 'frame_40mm_ap');
    // AP deals ~10.5x HE against MBT armor.
    expect(heTank).toBeLessThan(20);
    expect(apTank / heTank).toBeCloseTo(1.9 / 0.18, 2);
    // HE still wrecks soft-skins cleanly.
    expect(splashDamage(HUMVEE, 180, 'shell', 'frame_40mm')).toBeGreaterThan(150);
    // 105 mm Howitzer (680 dmg finisher blast * 3.4x armour scale) kills a 1000 HP MBT in 1-2 shots and vaporizes soft-skins in 1 shot.
    const howitzerTank = splashDamage(TANK, 680, 'finisher', 'frame_howitzer');
    expect(howitzerTank).toBeGreaterThanOrEqual(TANK.health * 0.5);
    expect(Math.ceil(TANK.health / howitzerTank)).toBeLessThanOrEqual(2);
    expect(splashDamage(HUMVEE, 680, 'finisher', 'frame_howitzer')).toBeGreaterThanOrEqual(HUMVEE.health);
    expect(splashDamage(TRUCK, 680, 'finisher', 'frame_howitzer')).toBeGreaterThanOrEqual(TRUCK.health);
  });

  it('Kiln thermite burns through armoured tanks and soft-skins with globs and pools, while plain napalm does not', () => {
    const globAmt = 9 * 1.5 * 0.5; // 6.75 per glob at 30 globs/s = 202.5 DPS
    const tankGlob = bulletDamage(TANK, part(TANK, 'hull'), globAmt, 'kiln_thermite');
    const tankPool = splashDamage(TANK, 35, 'barrel', 'kiln_thermite');
    expect(tankGlob).toBeCloseTo(globAmt, 5);
    expect(tankPool).toBeGreaterThan(20);
    // Combined stream (30 globs/s) + splash pool (4 ticks/s) melts a 1000 HP tank in ~3-4 s.
    const combinedDps = tankGlob * 30 + tankPool * 4;
    expect(TANK.health / combinedDps).toBeGreaterThan(2.5);
    expect(TANK.health / combinedDps).toBeLessThan(4.5);
    // Soft-skin vehicles also take thermite glob and pool damage.
    expect(bulletDamage(HUMVEE, part(HUMVEE, 'cab'), globAmt, 'kiln_thermite')).toBeCloseTo(globAmt * part(HUMVEE, 'cab').scale, 5);
    expect(splashDamage(HUMVEE, 35, 'barrel', 'kiln_thermite')).toBeGreaterThan(20);
    expect(bulletDamage(TRUCK, part(TRUCK, 'cab'), globAmt, 'kiln_thermite')).toBeCloseTo(globAmt * part(TRUCK, 'cab').scale, 5);
    // Plain kiln flame is still ignored by tank armour.
    expect(bulletDamage(TANK, part(TANK, 'hull'), 9, 'kiln')).toBe(0);
  });

  it('a dozen thermite pools around one tank sear it once a tick, not once a pool, while other blasts still stack', () => {
    const time = { elapsed: 10 };
    const take = vi.fn();
    const tank = {
      alive: true, def: TANK, searedAt: -Infinity, take,
      nearest(_at: THREE.Vector3, out: { distance: number; part: PartState | null }) { out.distance = 0; out.part = null; },
    };
    // Just the blast loop: its live list, its extras and the clock.
    const sys = Object.assign(Object.create(VehicleSystem.prototype) as VehicleSystem, {
      ctx: { time, coop: null }, live: [tank], extras: [],
    });
    const pool = { radius: 2.7, damage: 35, kind: 'barrel' as const, source: 'kiln_thermite', team: 'player' as const };
    for (let i = 0; i < 12; i++) sys.blast(new THREE.Vector3(i * 0.5, 0, 0), pool);
    expect(take).toHaveBeenCalledOnce();
    time.elapsed += THERMITE_SEAR_GAP / 2;
    sys.blast(new THREE.Vector3(), pool);
    expect(take).toHaveBeenCalledOnce();
    time.elapsed += THERMITE_SEAR_GAP;
    sys.blast(new THREE.Vector3(), pool);
    expect(take).toHaveBeenCalledTimes(2);
    // Two rockets landing together are two rockets.
    const rocket = { radius: 8, damage: 300, kind: 'rocket' as const, source: 'rocket', team: 'player' as const };
    sys.blast(new THREE.Vector3(), rocket);
    sys.blast(new THREE.Vector3(), rocket);
    expect(take).toHaveBeenCalledTimes(4);
  });
});

function drive(def: GroundDef, route: RoutePoint[], seconds: number, step: number, setup?: (d: Driver) => void): Driver {
  const d = new Driver(def.drive);
  const first = route[0]!;
  const yaw = Math.atan2(first.x, first.z);
  d.begin(0, 0, yaw, route);
  setup?.(d);
  for (let i = Math.round(seconds / step); i > 0; i--) d.update(step, Infinity);
  return d;
}

describe('the driver', () => {
  const straight: RoutePoint[] = [{ x: 0, z: 60, hold: 0 }];

  it('arrives and stops, and gets there by braking', () => {
    const d = drive(TRUCK, straight, 14, 1 / 60);
    expect(d.done).toBe(true);
    expect(Math.abs(d.speed)).toBeLessThan(0.2);
    expect(Math.hypot(d.x, d.z - 60)).toBeLessThan(3);
  });

  it('takes time to get going: a tank is slower off the line than a scout car', () => {
    const car = drive(HUMVEE, straight, 3, 1 / 60);
    const tank = drive(TANK, straight, 3, 1 / 60);
    expect(tank.z).toBeLessThan(car.z * 0.6);
    expect(tank.speed).toBeLessThan(TANK.drive.top);
  });

  it('is the same at 30 and 144 frames a second', () => {
    const slow = drive(TRUCK, [{ x: 0, z: 20, hold: 0 }, { x: 30, z: 40, hold: 0 }], 5, 1 / 30);
    const fast = drive(TRUCK, [{ x: 0, z: 20, hold: 0 }, { x: 30, z: 40, hold: 0 }], 5, 1 / 144);
    expect(Math.hypot(slow.x - fast.x, slow.z - fast.z)).toBeLessThan(0.3);
  });

  it('does not orbit a mark inside its turning circle', () => {
    const d = drive(TRUCK, [{ x: 12, z: 2, hold: 0 }], 12, 1 / 60);
    expect(d.done).toBe(true);
  });

  it('dips its nose under braking, and sits back under power', () => {
    const d = new Driver(TRUCK.drive);
    d.begin(0, 0, 0, [{ x: 0, z: 200, hold: 0 }]);
    for (let t = 0; t < 0.8; t += 1 / 60) d.update(1 / 60, Infinity);
    expect(d.pitch).toBeLessThan(0);
    for (let t = 0; t < 5; t += 1 / 60) d.update(1 / 60, Infinity);
    for (let t = 0; t < 0.6; t += 1 / 60) d.update(1 / 60, 0);
    expect(d.pitch).toBeGreaterThan(0);
  });

  it('stops short of something parked in the road', () => {
    const d = new Driver(TRUCK.drive);
    d.begin(0, 0, 0, [{ x: 0, z: 200, hold: 0 }]);
    for (let t = 0; t < 30; t += 1 / 60) d.update(1 / 60, Math.max(0, 40 - d.z));
    expect(d.z).toBeGreaterThan(36);
    expect(d.z).toBeLessThan(41);
    expect(Math.abs(d.speed)).toBeLessThan(0.3);
  });

  it('reverses tail first, then turns on its tracks to face the way it was told', () => {
    const d = new Driver(TANK.drive);
    d.begin(0, 0, Math.PI, [{ x: 0, z: 14, hold: 0 }]);
    d.reversing = true;
    d.face(Math.PI / 2);
    for (let t = 0; t < 14; t += 1 / 60) d.update(1 / 60, Infinity);
    expect(d.done).toBe(true);
    expect(Math.hypot(d.x, d.z - 14)).toBeLessThan(2);
    expect(Math.abs(wrapAngle(d.yaw - Math.PI / 2))).toBeLessThan(0.1);
  });

  it('coasts to a stop with nobody at the wheel', () => {
    const d = new Driver(TRUCK.drive);
    d.begin(0, 0, 0, [{ x: 0, z: 200, hold: 0 }]);
    for (let t = 0; t < 4; t += 1 / 60) d.update(1 / 60, Infinity);
    d.coasting = true;
    const at = d.z;
    for (let t = 0; t < 8; t += 1 / 60) d.update(1 / 60, Infinity);
    expect(d.z).toBeGreaterThan(at);
    expect(Math.abs(d.speed)).toBeLessThan(0.05);
  });
});

describe('scenery on a mission', () => {
  it('goes on nobody\'s books', () => {
    const m: Mission = {
      id: 'test', title: 'Test', loadout: { weapons: ['smg'], grenades: 0 }, zones: {}, marks: { a: { at: [1, 2, 3] } }, routes: {}, doors: {}, cutscenes: {}, lines: [], redeployLines: [],
      beats: [{ id: 'a', title: 'A', start: [{ do: 'vehicle', tag: 'old', kind: 'tank', at: 'a', state: 'wrecked' }], until: { after: 99 } }],
    };
    const host = new FakeHost();
    const run = new MissionRunner(m, host);
    run.start();
    expect(host.log).toContain('vehicle old');
    expect(run.left('old')).toBe(0);
  });
});

describe('a fixed flight', () => {
  const mark = (x: number, z: number, hold = 0, name = ''): FlightMark => ({ x, y: 30, z, hold, name, hit: false });
  const marks = [mark(0, 0), mark(100, 0, 0, 'a'), mark(200, 0, 10, 'b'), mark(200, 100, 0, 'c')];
  const path = new FlightPath(marks, 14);
  const v = new THREE.Vector3();

  it('takes about as long as its length and its hovers', () => {
    expect(path.ends).toBeGreaterThan(300 / 14 + 10);
    expect(path.ends).toBeLessThanOrEqual((300 / 14) * 1.45 + 10);
  });

  it('passes through its marks, and stays on one for its hold', () => {
    const arrive = path.arrival(2);
    expect(path.at(arrive, v).distanceTo(new THREE.Vector3(200, 30, 0))).toBeLessThan(0.01);
    expect(path.at(arrive + 9, v).distanceTo(new THREE.Vector3(200, 30, 0))).toBeLessThan(0.01);
    expect(path.at(path.ends, v).distanceTo(new THREE.Vector3(200, 30, 100))).toBeLessThan(0.01);
  });

  it('points along the way it is going, and does not swing in a hover', () => {
    expect(path.heading(path.arrival(1), v).x).toBeGreaterThan(0.9);
    const stopped = path.heading(path.arrival(2) + 1, new THREE.Vector3()).clone();
    expect(path.heading(path.arrival(2) + 8, v).distanceTo(stopped)).toBeLessThan(1e-6);
  });

  it('never jumps', () => {
    const a = new THREE.Vector3();
    let worst = 0;
    path.at(0, v);
    for (let t = 0; t < path.ends; t += 0.05) {
      path.at(t, a);
      worst = Math.max(worst, a.distanceTo(v) / 0.05);
      v.copy(a);
    }
    expect(worst).toBeLessThan(30);
  });
});

/**
 * Scramble, the two things it must get right (docs/proposals/implants-v2.md, section 2):
 *  - a Scrambled man walks the nav graph through the enemy manager's own movement step, so a wall stops him and a route takes him
 *    round it. Nothing writes his position;
 *  - a machine Scramble turns allied never targets or shoots the player, a teammate or an ally, fires its real guns for the
 *    player's side at enemy men and machines, and goes back to normal when the time is up.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core/events';
import type { Ctx, GameEvents } from '../core/contracts';
import type { ShotSpec } from '../core/gameplay';
import { ENEMIES } from '../enemies/data';
import { Enemy } from '../enemies/Enemy';
import type { AiWorld } from '../enemies/aiWorld';
import { updateMovement } from '../enemies/movement';
import type { NavGrid } from '../enemies/outpost/routes';
import { DOOR_GUNNER } from '../enemies/vehicles/data';
import { VehicleSystem } from '../enemies/vehicles';
import { Mount } from '../enemies/vehicles/mount';
import type { Vehicle } from '../enemies/vehicles/vehicle';
import { Chips } from './chips';
import { Sonar } from './sonar';
import { ScrambleChip } from './scramble';
import { TagChip } from './tag';

// ---------------------------------------------------------------------------------------------------------------------
// A walled yard: 24 x 24 one-metre cells, a wall down x = 10 from z = 0 to 15, the way round at z >= 16.
// ---------------------------------------------------------------------------------------------------------------------

const SIZE = 24;
const solid = (x: number, z: number): boolean => x < 0 || z < 0 || x >= SIZE || z >= SIZE || (x === 10 && z <= 15);
/** Deeper than the movement step's own 0.3 m ground sampling (movement.ts) inside a wall cell: through it, not brushing it. */
const inWall = (p: THREE.Vector3): boolean => {
  const at = (x: number, z: number): boolean => solid(Math.floor(x), Math.floor(z));
  return at(p.x, p.z) && at(p.x + 0.31, p.z) && at(p.x - 0.31, p.z) && at(p.x, p.z + 0.31) && at(p.x, p.z - 0.31);
};

function yardNav(): NavGrid & {
  groundHeight(x: number, y: number, z: number): number;
  nearest(p: THREE.Vector3, d: number, out: THREE.Vector3): boolean;
  flowDirection(): boolean;
  pathDistance(): number;
  linkAhead(): string;
} {
  const px: number[] = [];
  const pz: number[] = [];
  const clearance: number[] = [];
  const colStart = new Int32Array(SIZE * SIZE + 1);
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const c = z * SIZE + x;
      colStart[c + 1] = colStart[c]!;
      if (solid(x, z)) continue;
      px.push(x + 0.5);
      pz.push(z + 0.5);
      clearance.push(solid(x + 1, z) || solid(x - 1, z) || solid(x, z + 1) || solid(x, z - 1) ? 0 : 3);
      colStart[c + 1]!++;
    }
  }
  const n = px.length;
  return {
    nodeCount: n,
    px: Float32Array.from(px),
    py: new Float32Array(n),
    pz: Float32Array.from(pz),
    slopeX: new Float32Array(n),
    slopeZ: new Float32Array(n),
    clearance: Uint8Array.from(clearance),
    minX: 0,
    minZ: 0,
    nx: SIZE,
    nz: SIZE,
    colStart,
    locate(p) {
      const ix = Math.floor(p.x);
      const iz = Math.floor(p.z);
      if (ix < 0 || iz < 0 || ix >= SIZE || iz >= SIZE) return -1;
      const c = iz * SIZE + ix;
      return colStart[c] !== colStart[c + 1] ? colStart[c]! : -1;
    },
    groundHeight: (x, _y, z) => (solid(Math.floor(x), Math.floor(z)) ? NaN : 0),
    nearest: (p, _d, out) => {
      if (solid(Math.floor(p.x), Math.floor(p.z))) return false;
      out.copy(p);
      out.y = 0;
      return true;
    },
    // The flow field would take him to the player. A Scrambled man must never use it.
    flowDirection: () => false,
    pathDistance: () => 10,
    linkAhead: () => 'walk',
  };
}

interface Yard {
  chip: ScrambleChip;
  w: AiWorld;
  alive: Enemy[];
  damage: { target: Enemy; source: string; amount: number }[];
  playerHurt: unknown[];
  shots: ShotSpec[];
  step(dt: number): void;
}

function trooper(uid: number, x: number, z: number): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = 'trooper';
  e.def = ENEMIES.trooper;
  e.alive = true;
  e.health = e.maxHealth = 100;
  e.position.set(x, 0, z);
  e.center.set(x, 1, z);
  e.groundY = 0;
  e.groundSampleAt.set(x, z);
  e.lastProgress.set(x, 0, z);
  e.char = { anim: { setPosture: vi.fn(), play: vi.fn() }, mesh: new THREE.Mesh(), bones: [], root: new THREE.Group() } as unknown as Enemy['char'];
  return e;
}

function makeYard(rng: () => number): Yard {
  const nav = yardNav();
  const events = new EventBus<GameEvents>();
  const alive: Enemy[] = [];
  const damage: Yard['damage'] = [];
  const playerHurt: unknown[] = [];
  const shots: ShotSpec[] = [];
  const playerPos = new THREE.Vector3(2, 0, 2);
  const blocked = (from: THREE.Vector3, dir: THREE.Vector3, d: number): { distance: number } | null => {
    for (let t = 0; t < d; t += 0.25) if (solid(Math.floor(from.x + dir.x * t), Math.floor(from.z + dir.z * t))) return { distance: t };
    return null;
  };
  const ctx = {
    events,
    time: { playerDt: 1 / 30, dt: 1 / 30, realDt: 1 / 30, elapsed: 0, slowmo: 1 },
    player: {
      alive: true,
      eye: new THREE.Vector3(2, 1.7, 2),
      position: playerPos,
      forward: new THREE.Vector3(0, 0, -1),
      takeDamage: (d: unknown) => playerHurt.push(d),
    },
    world: { nav, bounds: new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(SIZE, 20, SIZE)), objects: {} },
    physics: {
      raycast: blocked,
      raycastInto: () => false,
    },
    render: { scene: new THREE.Scene(), highlight: vi.fn() },
    audio: { play: vi.fn() },
    hud: { feed: vi.fn(), callout: vi.fn(), floatText: vi.fn() },
    combat: {
      explode: vi.fn(),
      fireRay: (_o: unknown, _d: unknown, spec: ShotSpec) => { shots.push(spec); },
    },
    gore: { downed: () => null },
    enemies: {
      get alive() { return alive; },
      applyDamage: (target: Enemy, d: { amount: number; source: string }) => {
        damage.push({ target, source: d.source, amount: d.amount });
        return { killed: false, dealt: d.amount };
      },
      spawn: vi.fn(),
    },
  } as unknown as Ctx;
  const chips = new Chips(ctx, new Sonar(ctx));
  const chip = new ScrambleChip(ctx, chips, new TagChip(ctx, chips));
  chip.rng = rng;
  const w = {
    now: 0,
    ctx,
    director: { spendRay: () => false },
    enemies: { linksTaken: 0, alive, applyDamage: vi.fn() },
    player: { position: playerPos, eye: ctx.player.eye },
  } as unknown as AiWorld;
  return {
    chip, w, alive, damage, playerHurt, shots,
    // What a frame does: Scramble gives him his goal, then the enemy manager steps him (EnemyManager.updateEnemy: a scripted man
    // still runs `updateMovement`).
    step(dt: number) {
      chip.update(dt);
      w.now += dt;
      for (const e of alive) {
        if (e.alive && e.scriptedNpc && e.mode !== 'hold') updateMovement(e, w, dt, alive);
        // EnemyManager.place: the body follows the feet.
        e.center.set(e.position.x, e.position.y + 1, e.position.z);
      }
    },
  };
}

describe('a Scrambled man moves like any other enemy', () => {
  it('a berserk man with a wall between him and his target goes round it, never into it, and shoots only his own side', () => {
    const y = makeYard(() => 0.5);
    const mad = trooper(1, 6.5, 5.5);
    const buddy = trooper(2, 14.5, 5.5);
    y.alive.push(mad, buddy);
    y.chip.scrambleInfantry(mad, 'berserk_squad');
    expect(mad.scriptedNpc).toBe(true);

    let wentRound = false;
    for (let i = 0; i < 30 * 10 + 3; i++) {
      y.step(1 / 30);
      expect(inWall(mad.position), `inside the wall at step ${i}: ${mad.position.x.toFixed(2)}, ${mad.position.z.toFixed(2)}`).toBe(false);
      expect(mad.position.y).toBe(0);
      if (mad.position.z > 15.5) wentRound = true;
    }
    expect(wentRound).toBe(true);
    // He reached his man and shot him: only him, never the player.
    expect(y.damage.length).toBeGreaterThan(0);
    expect(y.damage.every(d => d.target === buddy && d.source === 'scramble_berserk')).toBe(true);
    expect(y.playerHurt).toEqual([]);
    expect(y.shots).toEqual([]);
    // When it is over he is his own again.
    expect(mad.scriptedNpc).toBe(false);
  });

  it('a panicking man runs about on reachable ground and is never inside the wall', () => {
    let seed = 7;
    const rng = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const y = makeYard(rng);
    // Standing beside the wall, where a straight run would go through it.
    const panic = trooper(3, 8.5, 8.5);
    y.alive.push(panic);
    y.chip.scrambleInfantry(panic, 'wild_panic');
    const start = panic.position.clone();
    let farthest = 0;
    for (let i = 0; i < 30 * 5.5; i++) {
      y.step(1 / 30);
      expect(inWall(panic.position), `inside the wall at step ${i}`).toBe(false);
      expect(panic.mode).toBe('point');
      farthest = Math.max(farthest, panic.position.distanceTo(start));
    }
    expect(farthest).toBeGreaterThan(3);
    expect(y.playerHurt).toEqual([]);
  });

  it('a grenade man runs the route to his target too', () => {
    const y = makeYard(() => 0.5);
    const mad = trooper(4, 6.5, 5.5);
    const buddy = trooper(5, 14.5, 5.5);
    y.alive.push(mad, buddy);
    y.chip.scrambleInfantry(mad, 'grenade_suicide');
    for (let i = 0; i < 30 * 1.7; i++) {
      y.step(1 / 30);
      expect(inWall(mad.position)).toBe(false);
    }
    expect(mad.position.x).toBeGreaterThan(6.5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------------------------------------------------

/** A tank-like stand-in for `findGroundTarget`: it needs a position, whether it is armoured, and the allied flag. */
function machine(uid: number, x: number, z: number, armoured = true): Vehicle {
  return {
    uid,
    position: new THREE.Vector3(x, 0, z),
    center: new THREE.Vector3(x, 1, z),
    velocity: new THREE.Vector3(),
    meshes: [],
    health: 600,
    take: vi.fn(),
    aimLift: 1.2,
    alive: true,
    retired: false,
    allied: null,
    def: { armoured, kind: 'tank' },
    retarget: vi.fn(),
  } as unknown as Vehicle;
}

function vehicleSystem(world: { player: THREE.Vector3; men: Enemy[]; machines: Vehicle[] }): VehicleSystem {
  const sys = Object.create(VehicleSystem.prototype) as VehicleSystem & Record<string, unknown>;
  Object.assign(sys, {
    ctx: {
      player: { alive: true, parked: false, interceptor: null, position: world.player, velocity: new THREE.Vector3() },
      allies: { allies: [{ alive: true, body: { position: new THREE.Vector3(3, 0, 3), velocity: new THREE.Vector3() }, shotAt: vi.fn() }] },
      enemies: { alive: world.men },
    },
    live: world.machines,
    friendlyTargets: new Set([{ alive: true, position: new THREE.Vector3(4, 0, 4), velocity: new THREE.Vector3(), takeDamage: vi.fn() }]),
    friendlyVehicleProvider: null,
    lineClear: () => true,
  });
  return sys;
}

describe('a machine Scramble turned allied', () => {
  const rig = () => {
    const men = [trooper(10, 40, 0), trooper(11, 120, 0)];
    const tank = machine(1, 0, 0);
    const world = { player: new THREE.Vector3(2, 0, 0), men, machines: [tank] };
    return { world, men, tank, sys: vehicleSystem(world) };
  };
  const look = (sys: VehicleSystem, tank: Vehicle, range = 95) =>
    sys.findGroundTarget(tank.position, range, { requireLos: true, preferArmor: true, by: tank });

  it('own side: it picks the player (the nearest) as it always did', () => {
    const { sys, tank } = rig();
    expect(look(sys, tank)?.kind).toBe('player');
  });

  it('allied: it never picks the player, a teammate, a squad ally or a friendly machine, and does pick the nearest enemy in range', () => {
    const { sys, tank, men } = rig();
    tank.allied = { caster: null };
    const t = look(sys, tank)!;
    expect(t.kind).toBe('enemy');
    expect(t.enemy).toBe(men[0]);
    // The soldier at 120 m is out of range, and without the near one it has nothing to shoot rather than turning on the player.
    men[0]!.alive = false;
    expect(look(sys, tank)).toBeNull();
  });

  it('allied: an enemy machine counts, armour first; a scrambled machine, a scripted man and a man with his hands up do not', () => {
    const { sys, tank, men, world } = rig();
    tank.allied = { caster: null };
    const foe = machine(2, 60, 0);
    const friend = machine(3, 10, 0);
    friend.allied = { caster: null };
    world.machines.push(foe, friend);
    // Armour is weighed 0.78: the foe at 60 m scores 47, the man at 40 m scores 40, so the man goes first. The allied one never counts.
    expect(look(sys, tank)?.enemy).toBe(men[0]);
    (men[0] as unknown as { scriptedNpc: boolean }).scriptedNpc = true;
    expect(look(sys, tank)?.machine).toBe(foe);
    (foe as unknown as { alive: boolean }).alive = false;
    expect(look(sys, tank)).toBeNull();
  });

  it('after the time is up it looks for the player again', () => {
    const y = makeYard(() => 0.5);
    const tank = machine(1, 0, 0);
    const list = (y.chip as unknown as { ctx: { enemies: { vehicles?: { live: Vehicle[] } } } }).ctx.enemies;
    list.vehicles = { live: [tank] };
    y.chip.scrambleVehicle(tank, 'vehicle_allied');
    expect(tank.allied).toEqual({ caster: null });
    expect(tank.retarget).toHaveBeenCalledTimes(1);
    y.step(11.9);
    expect(tank.allied).toEqual({ caster: null });
    y.step(0.2);
    expect(tank.allied).toBeNull();
    expect(tank.retarget).toHaveBeenCalledTimes(2);

    const sys = vehicleSystem({ player: new THREE.Vector3(2, 0, 0), men: [], machines: [tank] });
    expect(sys.findGroundTarget(tank.position, 95, { by: tank })?.kind).toBe('player');
  });

  it('the same for an aircraft, and a co-op guest\'s cast is that guest\'s doing', () => {
    const y = makeYard(() => 0.5);
    const heli = machine(7, 0, 0);
    (heli.def as { kind: string }).kind = 'chopper';
    (y.chip as unknown as { ctx: { enemies: { vehicles?: { live: Vehicle[] } } } }).ctx.enemies.vehicles = { live: [heli] };
    y.chip.applyRemote(7, true, 'aircraft_allied', '', 'guest-1');
    // A guest's browser only draws it; the host (no coop in this rig) runs it for real.
    expect(heli.allied).toEqual({ caster: 'guest-1' });
    y.chip.reset();
    expect(heli.allied).toBeNull();
  });

  it('its gun fires as the player\'s side (team player, scramble_ source) and fires as its own when not scrambled', () => {
    const fired: ShotSpec[] = [];
    const ctx = {
      combat: { fireRay: (_o: unknown, _d: unknown, s: ShotSpec) => { fired.push({ ...s }); }, enemyMuzzle: vi.fn() },
      audio: { play: vi.fn() },
    } as unknown as Ctx;
    const gun = {
      muzzle: (o: THREE.Vector3) => o.set(0, 0, 0),
      bore: (o: THREE.Vector3) => o.set(0, 0, -1),
      point: vi.fn(), snap: vi.fn(), recoil: vi.fn(),
    };
    const mount = new Mount(ctx, DOOR_GUNNER.gun, gun as never, 'enemy_door_gun', 'gunship_gun', 1);
    const fire = (): void => {
      for (let i = 0; i < 90 && mount.firing === false || i < 5; i++) mount.update(1 / 30, new THREE.Vector3(), new THREE.Vector3(0, 0, -40), true);
      for (let i = 0; i < 30; i++) mount.update(1 / 30, new THREE.Vector3(), new THREE.Vector3(0, 0, -40), true);
    };
    fire();
    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every(s => s.team === 'enemy' && s.source === 'enemy_door_gun')).toBe(true);
    fired.length = 0;
    mount.setAllied(true);
    fire();
    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every(s => s.team === 'player' && s.source === 'scramble_enemy_door_gun')).toBe(true);
    fired.length = 0;
    mount.setAllied(false);
    fire();
    expect(fired.every(s => s.team === 'enemy')).toBe(true);
  });
});

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { GrenadeReturn } from '../core/gameplay';
import type { AiWorld } from '../enemies/aiWorld';
import { Outpost } from '../enemies/outpost';
import type { Soldier } from '../enemies/outpost/soldier';
import { Combat } from './Combat';
import { SWORD } from './data';
import { makeRange } from './testkit';
import { THROWBACK, isThrowbackSource, safeThrowbackFuse, throwbackPriority, type IncomingGrenade } from './throwback';

function makeThrowbackCtx() {
  const scene = new THREE.Scene();
  const award = vi.fn();
  const callout = vi.fn();
  const feed = vi.fn();
  const hitMarker = vi.fn();
  const applyDamage = vi.fn(() => ({ killed: true, headshot: false, gibbed: false, damage: 180 }));
  const aliveEnemy = {
    uid: 77,
    id: 'trooper',
    alive: true,
    health: 100,
    maxHealth: 100,
    position: new THREE.Vector3(0, 0, -10),
    center: new THREE.Vector3(0, 1, -10),
    velocity: new THREE.Vector3(),
    yaw: 0,
    armor: 0,
    score: 100,
    isBoss: false,
    frozen: 0,
    burning: 0,
    machine: false,
    char: { rig: { height: 1.8 } },
  };

  const ctx = {
    render: {
      scene,
      post: { flash: vi.fn() },
    },
    physics: {
      raycast: (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
        if (d.y >= -1e-4 || o.y < 0) return null;
        const t = -o.y / d.y;
        if (t > max) return null;
        return {
          point: o.clone().addScaledVector(d, t),
          normal: new THREE.Vector3(0, 1, 0),
          distance: t,
          surface: 'concrete',
          collider: null,
        };
      },
      raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { point: THREE.Vector3; normal: THREE.Vector3; distance: number; surface: string; collider: null }) => {
        if (d.y >= -1e-4 || o.y < 0) return false;
        const t = -o.y / d.y;
        if (t > max) return false;
        out.point.copy(o).addScaledVector(d, t);
        out.normal.set(0, 1, 0);
        out.distance = t;
        out.surface = 'concrete';
        out.collider = null;
        return true;
      },
      radialImpulse: vi.fn(),
    },
    world: {
      objects: {
        damage: vi.fn(),
        damageBarrelsInSphere: vi.fn(),
        damageStructuresInSphere: vi.fn(),
        damageExplosivesInRadius: vi.fn(),
      },
      bounds: new THREE.Box3(new THREE.Vector3(-100, -10, -100), new THREE.Vector3(100, 100, 100)),
    },
    player: {
      alive: true,
      parked: false,
      position: new THREE.Vector3(0, 0, 0),
      eye: new THREE.Vector3(0, 1.65, 0),
      velocity: new THREE.Vector3(0, 0, 0),
      forward: new THREE.Vector3(0, 0, -1),
      damage: vi.fn(),
      push: vi.fn(),
    },
    camera: {
      fovPunch: vi.fn(),
      addTrauma: vi.fn(),
    },
    audio: {
      play: vi.fn(),
      playOneOf: vi.fn(),
    },
    fx: {
      explosion: vi.fn(),
      ring: vi.fn(),
      sparks: vi.fn(),
      smoke: vi.fn(),
      impact: vi.fn(),
      tracer: vi.fn(),
      bloodHit: vi.fn(),
    },
    hud: {
      callout,
      feed,
      hitMarker,
      floatText: vi.fn(),
    },
    progression: {
      award,
    },
    enemies: {
      alive: [aliveEnemy],
      raycast: () => null,
      query: (_center: THREE.Vector3, _radius: number, out: unknown[]) => {
        out.length = 0;
        out.push(aliveEnemy);
        return 1;
      },
      applyDamage,
      vehicles: {
        blast: vi.fn(),
        damageInSphere: vi.fn(),
        hit: vi.fn(),
      },
    },
    weapons: {
      modifiers: { damage: 1 },
    },
    gore: {
      blast: vi.fn(),
      blastStain: vi.fn(),
    },
    events: {
      emit: vi.fn(),
      on: vi.fn(),
    },
    time: {
      dt: 0.1,
      realDt: 0.1,
      slowmo: vi.fn(),
      hitStop: vi.fn(),
      realElapsed: 10,
    },
  } as unknown as Ctx;

  const combat = new Combat(ctx);
  combat.init(ctx);
  return { ctx, combat, award, callout, feed, hitMarker, applyDamage, aliveEnemy };
}

function makeThreatPool(n = 4): IncomingGrenade[] {
  return Array.from({ length: n }, () => ({
    position: new THREE.Vector3(),
    fuse: 0,
    maxFuse: 1,
    distance: 0,
    flash: false,
    inReach: false,
  }));
}

describe('Grenade Throwback & Deflection', () => {
  it('enforces safe fuse floor, source classification, and priority ordering', () => {
    expect(safeThrowbackFuse(0.2)).toBe(THROWBACK.minFuse);
    expect(safeThrowbackFuse(1.8)).toBe(1.8);
    expect(isThrowbackSource(THROWBACK.fragSource)).toBe(true);
    expect(isThrowbackSource(THROWBACK.flashSource)).toBe(true);
    expect(isThrowbackSource('grenade')).toBe(false);
    // Closer grenade in front of crosshair beats farther grenade behind player.
    expect(throwbackPriority(2.0, 0.95)).toBeLessThan(throwbackPriority(4.5, -0.5));
  });

  it('detects live enemy frag & flashbang threats and ignores player grenades', () => {
    const { combat } = makeThrowbackCtx();

    // Spawn a friendly grenade — must NOT appear as an enemy threat.
    combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1, -2),
      velocity: new THREE.Vector3(0, 0, -5),
      kind: 'grenade',
      team: 'player',
      damage: 100,
      source: 'grenade',
      fuse: 2.0,
    });
    const threats = makeThreatPool();
    expect(combat.listIncomingGrenades(new THREE.Vector3(0, 1.6, 0), THROWBACK.warnRange, threats)).toBe(0);

    // Spawn a live enemy frag grenade within grab reach.
    combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.2, -3),
      velocity: new THREE.Vector3(0, 0, 2),
      kind: 'grenade',
      team: 'enemy',
      damage: 90,
      source: 'enemy_grenade',
      fuse: 1.4,
    });
    expect(combat.listIncomingGrenades(new THREE.Vector3(0, 1.6, 0), THROWBACK.warnRange, threats)).toBe(1);
    expect(threats[0]!.flash).toBe(false);
    expect(threats[0]!.inReach).toBe(true);
    expect(threats[0]!.distance).toBeLessThan(THROWBACK.grabReach);
  });

  it('shows an enemy the player\'s own frags and lets him take one out of the world (Elite Troops)', () => {
    const { combat } = makeThrowbackCtx();
    const at = new THREE.Vector3(0, 0.2, -6);
    combat.spawnProjectile({ origin: at, velocity: new THREE.Vector3(), kind: 'grenade', team: 'player', damage: 100, source: 'grenade', fuse: 1.8 });
    combat.spawnProjectile({ origin: at, velocity: new THREE.Vector3(), kind: 'grenade', team: 'enemy', damage: 0, source: 'frag', fuse: 1.8 });
    const out = Array.from({ length: 4 }, () => ({ position: new THREE.Vector3(), fuse: 0, speed: 0 }));
    expect(combat.listPlayerGrenades(out)).toBe(1);
    expect(out[0]!.fuse).toBeCloseTo(1.8);
    expect(combat.takePlayerGrenade(new THREE.Vector3(10, 0, 0), 0.6)).toBe(-1);
    expect(combat.takePlayerGrenade(at, 0.6)).toBeCloseTo(1.8);
    expect(combat.listPlayerGrenades(out)).toBe(0);
  });

  it('snatches and hurls back live enemy frag grenades with safe fuse floor >= 0.95s', () => {
    const { combat } = makeThrowbackCtx();

    // Enemy frag with only 0.25 s left on fuse!
    combat.spawnProjectile({
      origin: new THREE.Vector3(0.2, 1.2, -2.8),
      velocity: new THREE.Vector3(0, 0, 1),
      kind: 'grenade',
      team: 'enemy',
      damage: 85,
      source: 'enemy_grenade',
      fuse: 0.25,
      explosion: { radius: 5.5, damage: 85, kind: 'grenade' },
    });

    const eye = new THREE.Vector3(0, 1.65, 0);
    const forward = new THREE.Vector3(0, 0, -1);
    const res = combat.throwBackGrenade(eye, forward, new THREE.Vector3(), 1.2);
    expect(res).not.toBeNull();
    expect(res!.flash).toBe(false);
    expect(res!.fuse).toBeGreaterThanOrEqual(THROWBACK.minFuse);

    // Should no longer be listed as an enemy threat!
    const threats = makeThreatPool();
    expect(combat.listIncomingGrenades(eye, THROWBACK.warnRange, threats)).toBe(0);
  });

  it('baseball-bats live enemy grenades with melee swings and punts multiple grenades with Frame stomp', () => {
    const { combat } = makeThrowbackCtx();

    combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.5, -2.1),
      velocity: new THREE.Vector3(0, 0, 5),
      kind: 'grenade',
      team: 'enemy',
      damage: 80,
      source: 'enemy_grenade',
      fuse: 0.4,
    });

    const impact = combat.batGrenade(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1));
    expect(impact).not.toBeNull();

    // Now spawn two more enemy grenades around a Distraint Frame stomp center and punt both!
    combat.spawnProjectile({
      origin: new THREE.Vector3(2, 0.5, 0),
      velocity: new THREE.Vector3(),
      kind: 'grenade',
      team: 'enemy',
      damage: 80,
      source: 'enemy_grenade',
      fuse: 0.6,
    });
    combat.spawnProjectile({
      origin: new THREE.Vector3(-3, 0.5, 1),
      velocity: new THREE.Vector3(),
      kind: 'grenade',
      team: 'enemy',
      damage: 80,
      source: 'enemy_grenade',
      fuse: 0.6,
    });

    const punted = combat.puntEnemyGrenades(new THREE.Vector3(0, 0, 0), 6, new THREE.Vector3(0, 0, 0));
    expect(punted).toBe(2);
  });

  it('identifies the original thrower separately from other kills by the same punt', () => {
    const { combat, aliveEnemy, ctx, applyDamage } = makeThrowbackCtx();
    const bystander = { ...aliveEnemy, uid: 78 };
    vi.spyOn(ctx.enemies, 'query').mockImplementation((_point, _radius, out) => {
      out[0] = aliveEnemy as never;
      out[1] = bystander as never;
      return 2;
    });
    enemyGrenade(combat, 'frag', new THREE.Vector3(0, 1.5, -2), 1, aliveEnemy.uid);
    combat.batGrenade(ctx.player.eye, ctx.player.forward, 4, undefined, true, 'kick');
    const p = combat.projectiles.active[0]!;
    p.position.copy(aliveEnemy.center);
    p.fuse = 0.01;
    combat.update();
    expect(applyDamage).toHaveBeenCalledWith(aliveEnemy, expect.objectContaining({ trick: 'puntReturn' }));
    expect(applyDamage).toHaveBeenCalledWith(bystander, expect.objectContaining({ trick: 'punt' }));
  });

  it('keeps the throwback callout but leaves the one feed line and bonus to the score keeper', () => {
    const { combat, award, callout, feed } = makeThrowbackCtx();

    combat.explode(new THREE.Vector3(0, 1, -10), {
      radius: 7,
      damage: 200,
      kind: 'grenade',
      source: THROWBACK.fragSource,
      team: 'player',
      selfDamage: 0,
    });

    expect(callout).toHaveBeenCalledWith('RETURN TO SENDER');
    expect(feed).not.toHaveBeenCalled();
    expect(award).not.toHaveBeenCalled();
  });

  it.each([
    ['kick', false, 'punt'], ['slice', false, 'bat'], ['throw', false, 'throwBack'],
    ['kick', true, 'puntShot'], ['slice', true, 'batShot'], ['throw', true, 'throwShot'],
    ['air', true, 'airShot'], ['ground', true, 'groundShot'],
  ] as const)('keeps the %s setup through detonation (shot = %s) and clears the pooled projectile', (how, shot, trick) => {
    const { combat, applyDamage, aliveEnemy } = makeThrowbackCtx();
    const eye = new THREE.Vector3(0, 1.6, 0);
    const forward = new THREE.Vector3(0, 0, -1);
    const spawn = () => combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.5, -2), velocity: forward, kind: 'grenade', team: 'enemy',
      damage: 0, source: 'frag', fuse: 1, explosion: { radius: 5, damage: 85, kind: 'grenade' },
    });
    spawn();
    const p = combat.projectiles.active[0]!;
    if (how === 'throw') combat.throwBackGrenade(eye, forward, new THREE.Vector3());
    if (how === 'kick' || how === 'slice') combat.batGrenade(eye, forward, 4, undefined, true, how);
    p.position.copy(aliveEnemy.center);
    p.resting = how === 'ground';
    if (shot) combat.fireRay(eye, p.position.clone().sub(eye).normalize(), { source: 'smg', team: 'player', damage: 25 });
    else {
      p.fuse = 0.01;
      combat.update();
    }
    expect(applyDamage).toHaveBeenCalledWith(aliveEnemy, expect.objectContaining({ trick, type: 'explosive' }));
    spawn();
    expect(combat.projectiles.active[0]!.trick).toBeUndefined();
  });
});

/** Every `emit(name, payload)` the harness saw for `name`. */
function emitted(ctx: Ctx, name: string): Record<string, unknown>[] {
  return (ctx.events.emit as ReturnType<typeof vi.fn>).mock.calls.filter(c => c[0] === name).map(c => {
    const p = c[1] as Record<string, unknown>;
    // `flashbang:bang`'s payload is reused: copy what it said at the time.
    return { ...p, position: (p.position as THREE.Vector3 | undefined)?.clone() };
  });
}

function enemyGrenade(combat: Combat, source: 'flashbang' | 'frag', at: THREE.Vector3, fuse = 0.6, thrower = 42): void {
  combat.spawnProjectile({ origin: at, velocity: new THREE.Vector3(), kind: 'grenade', team: 'enemy', damage: 0, source, fuse, thrower });
}

describe('Returning a flashbang through player input', () => {
  it.each([
    ['kick', 'kick'],
    ['throw back', 'throw'],
    ['katana guard', 'slice'],
    ['katana parry', 'slice'],
  ] as const)('%s flashes and dazes a soldier where the projectile goes off', async (action, how) => {
    const r = await makeRange();
    r.player.eye.y = 1.65;
    if (action.startsWith('katana')) {
      r.weapons.give('sword');
      r.weapons.switchTo('sword');
      r.run(0.5);
      r.input.simulate('aim', true);
      r.run(0.35 + SWORD.windup.parryWindow + 0.15);
      expect(r.weapons.guarding).toBe(true);
    }
    const lights = vi.fn();
    r.ctx.render = { lights: { flash: lights }, post: { chromatic() {} } } as unknown as Ctx['render'];
    const w = { ctx: r.ctx, now: 1, director: { clearLine: () => true } } as unknown as AiWorld;
    const playerFlash = vi.fn(() => false);
    const soldier = (uid: number, x: number, z: number) => ({
      e: { uid, position: new THREE.Vector3(x, 0, z), yaw: -Math.PI / 2 },
      fighting: true,
      injuries: { concussedUntil: 0 },
    });
    const nearPlayer = soldier(42, 1, -1);
    const downrange = soldier(7, 2, -20);
    const outpost: Outpost = Object.assign(Object.create(Outpost.prototype), {
      w, soldiers: [nearPlayer, downrange], dazed: 0, clearLine: () => true, suppression: { flash: playerFlash },
    });
    r.ctx.events.on('flashbang:bang', bang => outpost.bang(bang.position, nearPlayer as unknown as Soldier, bang.returned));

    const returns: unknown[] = [];
    const bangs: { position: THREE.Vector3; returned: boolean; by: number }[] = [];
    r.ctx.events.on('grenade:returned', result => returns.push(result));
    r.ctx.events.on('flashbang:bang', bang => bangs.push({ ...bang, position: bang.position.clone() }));
    const katana = how === 'slice';
    const grenadeAt = new THREE.Vector3(0, katana ? 1 : 0.3, -2);
    r.combat.spawnProjectile({
      origin: grenadeAt, velocity: new THREE.Vector3(0, 0, katana ? 16 : 0),
      kind: 'grenade', team: 'enemy', damage: 0, source: 'flashbang', fuse: 0.75, thrower: 42,
      explosion: { radius: 0.5, damage: 0, kind: 'grenade' },
    });
    if (action === 'kick') r.tap('melee');
    if (action === 'throw back') r.tap('grenade');
    if (action === 'katana parry') r.tap('fire');
    r.run(0.45);

    expect(returns).toEqual([expect.objectContaining({ how, kind: 'flash', thrower: 42 })]);
    const p = r.combat.projectiles.active.find(p => p.source === THROWBACK.flashSource)!;
    expect(p).toBeDefined();
    expect(p.position.z).toBeLessThan(-4);
    expect(bangs).toHaveLength(0);
    while (p.fuse > 1 / 60 && p.live) r.run(1 / 60);
    const landing = p.position.clone();
    expect(landing.z).toBeLessThan(-12);
    expect(landing.distanceTo(grenadeAt)).toBeGreaterThan(10);
    downrange.e.position.copy(landing).add(new THREE.Vector3(2, -landing.y, 0));
    r.run(1);

    expect(bangs).toEqual([{ position: landing, returned: true, by: 42 }]);
    expect(lights).toHaveBeenCalledExactlyOnceWith(landing, 0xffffff, 18, 12, 0.25);
    expect(downrange.injuries.concussedUntil - w.now).toBeGreaterThan(4);
    expect(nearPlayer.injuries.concussedUntil).toBe(0);
    expect(playerFlash).not.toHaveBeenCalled();
    expect(r.player.damage).toHaveLength(0);
    expect(r.record.explosions).toBe(0);
  });
});

describe('A flashbang goes off where the grenade does (owner, 2026-12-04)', () => {
  it('thrown back, its bang is far down the throw, and the return is told as `throw` with its thrower', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 0.3, -1.5));
    combat.throwBackGrenade(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1);
    const back = emitted(ctx, 'grenade:returned');
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ how: 'throw', thrower: 42, kind: 'flash' });
    expect((back[0]!.pos as THREE.Vector3).z).toBeCloseTo(-1.5, 1);
    for (let i = 0; i < 15; i++) combat.update();
    const bangs = emitted(ctx, 'flashbang:bang');
    expect(bangs).toHaveLength(1);
    expect(bangs[0]).toMatchObject({ by: 42, returned: true });
    // Not at the player's feet, where the soldier aimed: 12 m and more down the throw.
    expect((bangs[0]!.position as THREE.Vector3).distanceTo(ctx.player.eye)).toBeGreaterThan(12);
  });

  it('left alone it goes off where it lies, unreturned', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(3, 0.3, -6), 0.2);
    for (let i = 0; i < 5; i++) combat.update();
    const bangs = emitted(ctx, 'flashbang:bang');
    expect(bangs).toHaveLength(1);
    expect(bangs[0]).toMatchObject({ by: 42, returned: false });
    expect((bangs[0]!.position as THREE.Vector3).distanceTo(new THREE.Vector3(3, 0.3, -6))).toBeLessThan(0.5);
    expect(emitted(ctx, 'grenade:returned')).toHaveLength(0);
  });

  it('a frag makes no bang', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'frag', new THREE.Vector3(3, 0.3, -6), 0.2);
    for (let i = 0; i < 5; i++) combat.update();
    expect(emitted(ctx, 'flashbang:bang')).toHaveLength(0);
  });
});

describe('`grenade:returned`: how each return is told (the chatter contract)', () => {
  it('a kick says kick, a blade swing says slice, a Frame punt says kick', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'frag', new THREE.Vector3(0, 1.5, -2));
    expect(combat.batGrenade(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1), 3.4, undefined, undefined, 'kick')).not.toBeNull();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 1.5, -2), 0.6, 7);
    expect(combat.batGrenade(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1))).not.toBeNull();
    enemyGrenade(combat, 'frag', new THREE.Vector3(30, 0.5, 30), 0.6, 0);
    expect(combat.puntEnemyGrenades(new THREE.Vector3(30, 0, 30), 6, new THREE.Vector3(29, 0, 29))).toBe(1);
    const back = emitted(ctx, 'grenade:returned');
    expect(back.map(b => [b.how, b.kind, b.thrower])).toEqual([['kick', 'frag', 42], ['slice', 'flash', 7], ['kick', 'frag', null]]);
  });

  it('shot out of the air says shot, and a flash shot down bangs where it was hit', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 4, -20));
    const projectiles = (combat as unknown as { projectiles: { live: { live: boolean }[]; detonate(p: unknown): void } }).projectiles;
    projectiles.detonate(projectiles.live.find(p => p.live));
    expect(emitted(ctx, 'grenade:returned')[0]).toMatchObject({ how: 'shot', kind: 'flash', thrower: 42 });
    const bang = emitted(ctx, 'flashbang:bang')[0]!;
    expect((bang.position as THREE.Vector3).distanceTo(new THREE.Vector3(0, 4, -20))).toBeLessThan(0.5);
    // The player set it off: a returned flash, not the soldiers' own (no "Who threw that?").
    expect(bang.returned).toBe(true);
  });

  it('co-op: a guest returning their copy tells the host, not its own game; the host lets the real one go and tells it', () => {
    // Guest: the copy (cosmetic, numbered by the host) is sent back. The host hears `projret`; nothing local is announced.
    const guest = makeThrowbackCtx();
    const world = { projectileReturned: vi.fn(), projectileShot: vi.fn(), projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, projectile: () => 0, blast: vi.fn() };
    enemyGrenade(guest.combat, 'flashbang', new THREE.Vector3(0, 0.3, -1.5));
    const copy = (guest.combat as unknown as { projectiles: { live: { live: boolean; cosmetic: boolean; netId: number }[] } }).projectiles.live.find(p => p.live)!;
    copy.cosmetic = true;
    copy.netId = 9;
    (guest.ctx as unknown as { coop: unknown }).coop = { world };
    guest.combat.throwBackGrenade(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1);
    expect(world.projectileReturned).toHaveBeenCalledWith(9, 'throw');
    expect(world.projectileShot).not.toHaveBeenCalled();
    expect(emitted(guest.ctx, 'grenade:returned')).toHaveLength(0);

    // Host: its real grenade, number 9, is let go without a blast, and the return is told with the guest's `how`.
    const host = makeThrowbackCtx();
    const hostWorld = { ...world, projectile: () => 9, projectileGone: vi.fn() };
    (host.ctx as unknown as { coop: unknown }).coop = { hosting: true, world: hostWorld };
    enemyGrenade(host.combat, 'flashbang', new THREE.Vector3(0, 0.3, -1.5));
    host.combat.returnProjectile(9, 'kick');
    expect(emitted(host.ctx, 'grenade:returned')[0]).toMatchObject({ how: 'kick', kind: 'flash', thrower: 42 });
    expect(hostWorld.projectileGone).toHaveBeenCalledWith(9);
    for (let i = 0; i < 10; i++) host.combat.update();
    expect(emitted(host.ctx, 'flashbang:bang')).toHaveLength(0);
  });
});

/** The live projectiles behind a Combat, for the tests. */
type Live = { live: boolean; cosmetic: boolean; netId: number; awaiting: boolean; fuse: number; position: THREE.Vector3; team: string };
const projectilesOf = (combat: Combat) => (combat as unknown as { projectiles: { live: Live[]; detonate(p: unknown): void; caughtInBlast(c: THREE.Vector3, r: number): void } }).projectiles;
const liveGrenade = (combat: Combat): Live => projectilesOf(combat).live.find(p => p.live)!;
const run = (combat: Combat, seconds: number) => { for (let t = 0; t < seconds; t += 0.1) combat.update(); };
const bangsOf = (ctx: Ctx) => emitted(ctx, 'flashbang:bang');

describe('Where a returned flash actually goes off: one bang, there, whatever sent it', () => {
  const eye = new THREE.Vector3(0, 1.65, 0);

  it('kicked: it goes off far down the kick, once', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 1.0, -1.5), 0.3);
    expect(combat.batGrenade(eye, new THREE.Vector3(0, 0.05, -1).normalize(), 3.4, undefined, undefined, 'kick')).not.toBeNull();
    run(combat, 3);
    const bangs = bangsOf(ctx);
    expect(bangs).toHaveLength(1);
    expect((bangs[0]!.position as THREE.Vector3).z).toBeLessThan(-15);
    expect(bangs[0]!.returned).toBe(true);
  });

  it('batted by a blade: the same, down the swing', () => {
    const { ctx, combat } = makeThrowbackCtx();
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 1.5, -2), 0.3);
    expect(combat.batGrenade(eye, new THREE.Vector3(0, 0, -1))).not.toBeNull();
    run(combat, 3);
    const bangs = bangsOf(ctx);
    expect(bangs).toHaveLength(1);
    expect((bangs[0]!.position as THREE.Vector3).z).toBeLessThan(-15);
  });

  it('punted by the Frame: it goes off well clear of the stomp, away from the mech', () => {
    const { ctx, combat } = makeThrowbackCtx();
    const stomp = new THREE.Vector3(20, 0, 20);
    enemyGrenade(combat, 'flashbang', new THREE.Vector3(21, 0.5, 20), 0.3);
    expect(combat.puntEnemyGrenades(stomp, 6, stomp)).toBe(1);
    run(combat, 3);
    const bangs = bangsOf(ctx);
    expect(bangs).toHaveLength(1);
    const at = bangs[0]!.position as THREE.Vector3;
    expect(at.distanceTo(stomp)).toBeGreaterThan(12);
    expect(at.x).toBeGreaterThan(stomp.x + 10);
  });

  it('cooked off by a blast where it lies: it goes off there, at once, not on its fuse', () => {
    const { ctx, combat } = makeThrowbackCtx();
    const lying = new THREE.Vector3(5, 0.12, -8);
    enemyGrenade(combat, 'flashbang', lying, 3);
    projectilesOf(combat).caughtInBlast(new THREE.Vector3(6, 0.5, -8), 4);
    run(combat, 0.3);
    const bangs = bangsOf(ctx);
    expect(bangs).toHaveLength(1);
    expect((bangs[0]!.position as THREE.Vector3).distanceTo(lying)).toBeLessThan(0.5);
    run(combat, 4);
    expect(bangsOf(ctx)).toHaveLength(1);
  });
});

/**
 * Co-op: one grenade, one blast, on every screen, in every order. A guest's return is a request; until the host says the
 * grenade is theirs it flies but cannot go off; a refused one goes quietly. A guest never bangs a flash itself: the host does.
 */
describe('Co-op: a guest sending an enemy grenade back', () => {
  /** A host with enemy flashbang #9 live, and guests with a copy of it each, wired as net/world/enemyFire.ts does. */
  function match(guests = 1, fuse = 1.6) {
    const host = makeThrowbackCtx();
    const hostWorld = { projectile: () => 9, projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, blast: vi.fn() };
    (host.ctx as unknown as { coop: unknown }).coop = { hosting: true, world: hostWorld };
    enemyGrenade(host.combat, 'flashbang', new THREE.Vector3(0, 0.3, -1.5), fuse);
    const told: { from: number; id: number; at: THREE.Vector3 }[] = [];
    const sides = Array.from({ length: guests }, (_, g) => {
      const side = makeThrowbackCtx();
      enemyGrenade(side.combat, 'flashbang', new THREE.Vector3(0, 0.3, -1.5), fuse);
      const copy = liveGrenade(side.combat);
      copy.cosmetic = true;
      copy.netId = 9;
      const asked: { id: number; how: GrenadeReturn }[] = [];
      const world = {
        projectileReturned: (id: number, how: GrenadeReturn) => asked.push({ id, how }),
        flashReturned: (id: number, at: THREE.Vector3) => told.push({ from: g, id, at: at.clone() }),
        projectileShot: vi.fn(), projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, projectile: () => 0, blast: vi.fn(),
      };
      (side.ctx as unknown as { coop: unknown }).coop = { hosting: false, world };
      return { ...side, asked };
    });
    /** The host reads guest `g`'s `projret` and answers (`projok`). */
    const deliver = (g: number) => {
      const side = sides[g]!;
      const ask = side.asked.shift()!;
      side.combat.returnVerdict(ask.id, host.combat.returnProjectile(ask.id, ask.how) !== null);
    };
    return { host, sides, told, deliver };
  }
  const eye = new THREE.Vector3(0, 1.65, 0);
  const ahead = new THREE.Vector3(0, 0, -1);
  const back = (side: { combat: Combat }) => side.combat.throwBackGrenade(eye, ahead, new THREE.Vector3(), 1);

  it('in time: the host lets its grenade go, the guest\'s goes off down the throw, and the host is asked to bang it once', () => {
    const { host, sides, told, deliver } = match();
    expect(back(sides[0]!)!.flash).toBe(true);
    deliver(0);
    run(host.combat, 3);
    run(sides[0]!.combat, 3);
    expect(bangsOf(host.ctx)).toHaveLength(0);
    expect(bangsOf(sides[0]!.ctx)).toHaveLength(0);
    expect(emitted(sides[0]!.ctx, 'grenade:returned')).toHaveLength(0);
    expect(emitted(host.ctx, 'grenade:returned')).toHaveLength(1);
    expect(told).toHaveLength(1);
    expect(told[0]!.at.z).toBeLessThan(-12);
  });

  it('late: the host\'s went off before the return reached it; the guest\'s goes quietly, so one bang in all', () => {
    const { host, sides, told, deliver } = match(1, 0.3);
    expect(back(sides[0]!)).not.toBeNull();
    // The host's grenade goes off while the guest's word is on the wire.
    run(host.combat, 0.6);
    expect(bangsOf(host.ctx)).toHaveLength(1);
    run(sides[0]!.combat, 0.3);
    deliver(0);
    run(sides[0]!.combat, 4);
    run(host.combat, 2);
    expect(told).toHaveLength(0);
    expect(bangsOf(host.ctx)).toHaveLength(1);
    expect(bangsOf(sides[0]!.ctx)).toHaveLength(0);
    expect(projectilesOf(sides[0]!.combat).live.filter(p => p.live)).toHaveLength(0);
  });

  it('two guests send it back: the first is given it, the second goes quietly, one bang', () => {
    const { host, sides, told, deliver } = match(2);
    back(sides[0]!);
    back(sides[1]!);
    deliver(0);
    deliver(1);
    for (const side of sides) run(side.combat, 3);
    run(host.combat, 3);
    expect(told).toHaveLength(1);
    expect(told[0]!.from).toBe(0);
    expect(bangsOf(host.ctx)).toHaveLength(0);
    expect(emitted(host.ctx, 'grenade:returned')).toHaveLength(1);
  });

  it('the host\'s own player sent it back first: the guest\'s return is refused, one bang (the host\'s)', () => {
    const { host, sides, told, deliver } = match();
    expect(host.combat.throwBackGrenade(eye, ahead, new THREE.Vector3(), 1)).not.toBeNull();
    back(sides[0]!);
    deliver(0);
    run(host.combat, 3);
    run(sides[0]!.combat, 4);
    expect(told).toHaveLength(0);
    expect(bangsOf(host.ctx)).toHaveLength(1);
  });

  it('its fuse runs out while the guest waits: held, then off once when the host says so', () => {
    const { sides, told, deliver } = match();
    back(sides[0]!);
    run(sides[0]!.combat, 2);
    expect(told).toHaveLength(0);
    expect(liveGrenade(sides[0]!.combat).awaiting).toBe(true);
    deliver(0);
    run(sides[0]!.combat, 1);
    expect(told).toHaveLength(1);
  });

  it('the host never answers: it goes quietly, never a bang of its own', () => {
    const { sides, told } = match();
    back(sides[0]!);
    run(sides[0]!.combat, 6);
    expect(told).toHaveLength(0);
    expect(projectilesOf(sides[0]!.combat).live.filter(p => p.live)).toHaveLength(0);
  });
});

describe('Grenade bounce clink and punt audio', () => {
  const eye = new THREE.Vector3(0, 1.65, 0);
  const ahead = new THREE.Vector3(0, 0, -1);

  const playsOf = (ctx: Ctx, id: string) =>
    (ctx.audio.play as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(c => c[0] === id);

  it('wall/floor bounce plays grenade_clink with pitch in [0.8, 1.25] and audible volume floor >= 0.35', () => {
    const { ctx, combat } = makeThrowbackCtx();
    const time = ctx.time as unknown as { dt: number; elapsed: number };
    time.dt = 0.02;
    time.elapsed = 1;

    // Gentle drop just above the 1.5 m/s gate: previously ~0.16 volume, now floored at 0.35.
    combat.spawnProjectile({
      kind: 'grenade',
      team: 'player',
      origin: new THREE.Vector3(0, 0.14, -4),
      velocity: new THREE.Vector3(0, -1.9, 0),
      gravity: 9.8,
      fuse: 3,
      damage: 170,
      explosion: { radius: 5.5, damage: 170, kind: 'grenade' },
      source: 'grenade',
    });
    combat.update();

    const clinks = playsOf(ctx, 'grenade_clink');
    expect(clinks).toHaveLength(1);
    const opts = clinks[0]![1] as { volume: number; pitch: number; pitchJitter: number; position: THREE.Vector3 };
    expect(opts.volume).toBeGreaterThanOrEqual(0.35);
    expect(opts.volume).toBeLessThanOrEqual(1);
    expect(opts.pitch).toBeGreaterThanOrEqual(0.8);
    expect(opts.pitch).toBeLessThanOrEqual(1.25);
    expect(opts.pitchJitter).toBe(0);
    expect(playsOf(ctx, 'grenade_bounce')).toHaveLength(0);
  });

  it('suppresses double clink inside the 0.06 s per-grenade gap, then clinks again once the gap passes', () => {
    const { ctx, combat } = makeThrowbackCtx();
    const time = ctx.time as unknown as { dt: number; elapsed: number };
    time.dt = 0.02;
    time.elapsed = 5;

    combat.spawnProjectile({
      kind: 'grenade',
      team: 'enemy',
      origin: new THREE.Vector3(0, 0.14, -4),
      velocity: new THREE.Vector3(0, -3.5, 0),
      gravity: 9.8,
      fuse: 3,
      damage: 100,
      explosion: { radius: 5, damage: 100, kind: 'grenade' },
      source: 'frag',
    });
    combat.update();
    expect(playsOf(ctx, 'grenade_clink')).toHaveLength(1);

    // Force a second bounce only 0.03 s later on the same grenade -> suppressed by the 0.06 s gap.
    const g = liveGrenade(combat) as unknown as { position: THREE.Vector3; velocity: THREE.Vector3; resting: boolean };
    g.resting = false;
    g.position.set(0, 0.14, -4);
    g.velocity.set(0, -3.5, 0);
    time.elapsed = 5.03;
    combat.update();
    expect(playsOf(ctx, 'grenade_clink')).toHaveLength(1);

    // Force another bounce after 0.07 s from the first clink -> allowed.
    g.resting = false;
    g.position.set(0, 0.14, -4);
    g.velocity.set(0, -3.5, 0);
    time.elapsed = 5.07;
    combat.update();
    expect(playsOf(ctx, 'grenade_clink')).toHaveLength(2);
  });

  it('kick and slice of a frag and of a flash each play grenade_punt exactly once', () => {
    for (const source of ['frag', 'flashbang'] as const) {
      for (const how of ['kick', 'slice'] as const) {
        const { ctx, combat } = makeThrowbackCtx();
        enemyGrenade(combat, source, new THREE.Vector3(0, 1.2, -1.6), 1.5);
        expect(combat.batGrenade(eye, ahead, 3.4, undefined, undefined, how)).not.toBeNull();
        expect(playsOf(ctx, 'grenade_punt')).toHaveLength(1);
      }
    }
  });

  it('throw and shot do NOT play grenade_punt', () => {
    // Grabbed and thrown back ('throw')
    {
      const { ctx, combat } = makeThrowbackCtx();
      enemyGrenade(combat, 'frag', new THREE.Vector3(0, 1.2, -1.5), 1.5);
      expect(combat.throwBackGrenade(eye, ahead, new THREE.Vector3(), 1)).not.toBeNull();
      expect(playsOf(ctx, 'grenade_punt')).toHaveLength(0);
    }
    // Shot out of the air ('shot')
    {
      const { ctx, combat } = makeThrowbackCtx();
      enemyGrenade(combat, 'flashbang', new THREE.Vector3(0, 1.2, -4), 1.5);
      projectilesOf(combat).detonate(liveGrenade(combat));
      expect(playsOf(ctx, 'grenade_punt')).toHaveLength(0);
    }
  });

  it('co-op: guest punting plays grenade_punt locally once; host plays once on accepted kick/slice projret and never on throw', () => {
    const guest = makeThrowbackCtx();
    const guestWorld = { projectileReturned: vi.fn(), projectileShot: vi.fn(), projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, projectile: () => 0, blast: vi.fn() };
    (guest.ctx as unknown as { coop: unknown }).coop = { hosting: false, world: guestWorld };
    enemyGrenade(guest.combat, 'frag', new THREE.Vector3(0, 1.2, -1.5), 1.5);
    const copy = liveGrenade(guest.combat);
    copy.cosmetic = true;
    copy.netId = 12;
    expect(guest.combat.batGrenade(eye, ahead, 3.4, undefined, undefined, 'kick')).not.toBeNull();
    expect(playsOf(guest.ctx, 'grenade_punt')).toHaveLength(1);
    expect(guestWorld.projectileReturned).toHaveBeenCalledWith(12, 'kick');

    const host = makeThrowbackCtx();
    const hostWorld = { projectile: () => 12, projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, blast: vi.fn() };
    (host.ctx as unknown as { coop: unknown }).coop = { hosting: true, world: hostWorld };
    enemyGrenade(host.combat, 'frag', new THREE.Vector3(0, 1.2, -1.5), 1.5);
    expect(host.combat.returnProjectile(12, 'kick')).not.toBeNull();
    expect(playsOf(host.ctx, 'grenade_punt')).toHaveLength(1);

    // Accepted 'throw' on host must NOT play grenade_punt.
    const hostThrow = makeThrowbackCtx();
    const hostThrowWorld = { projectile: () => 13, projectileGone: vi.fn(), landed: vi.fn(), launched: () => 0, blast: vi.fn() };
    (hostThrow.ctx as unknown as { coop: unknown }).coop = { hosting: true, world: hostThrowWorld };
    enemyGrenade(hostThrow.combat, 'flashbang', new THREE.Vector3(0, 1.2, -1.5), 1.5);
    expect(hostThrow.combat.returnProjectile(13, 'throw')).not.toBeNull();
    expect(playsOf(hostThrow.ctx, 'grenade_punt')).toHaveLength(0);
  });
});


describe('A batted grenade keeps its old impact sound under grenade_punt (owner)', () => {
  const spawn = (r: Awaited<ReturnType<typeof makeRange>>, at = new THREE.Vector3(0, 1.3, -1.6)) =>
    r.combat.spawnProjectile({
      origin: at, velocity: new THREE.Vector3(), kind: 'grenade', team: 'enemy', damage: 0, source: 'frag', fuse: 3,
      explosion: { radius: 5, damage: 80, kind: 'grenade' },
    });

  it('a kick bat plays kick_hit and grenade_punt', async () => {
    const r = await makeRange();
    r.player.eye.y = 1.65;
    spawn(r);
    r.tap('melee');
    r.run(0.45);
    expect(r.record.sounds).toContain('grenade_punt');
    expect(r.record.sounds).toContain('kick_hit');
  });

  it('a melee swing bat plays metal_clang and grenade_punt', async () => {
    const r = await makeRange();
    r.player.eye.y = 1.65;
    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.run(0.5);
    spawn(r);
    r.tap('fire');
    r.run(0.6);
    expect(r.record.sounds).toContain('grenade_punt');
    expect(r.record.sounds).toContain('metal_clang');
  });
});

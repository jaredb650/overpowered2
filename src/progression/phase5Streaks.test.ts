/**
 * Phase 5 verification: all 12 new Streak Implants, Mk I/II/III scaling, Maker Set 2pc/3pc runtime
 * bonuses, cross-item synergies, and HUD trigger progress pills ("BUTCHER 3/5", rearm timers).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo, GameEvents } from '../core/contracts';
import type { EnemyInstance, KillEvent } from '../core/gameplay';
import { EventBus } from '../core/events';
import { makeCtx } from '../sandbox/harness';
import { enlist } from '../enemies/outpost/soldier';
import { createProgression } from './index';
import type { Loadout } from './implants';
import type { ChipId } from '../contracts/chips';

if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: { addEventListener: () => void }; addEventListener: () => void; removeEventListener: () => void }).window = { addEventListener: () => {} };
  (globalThis as unknown as { addEventListener: () => void; removeEventListener: () => void }).addEventListener = () => {};
  (globalThis as unknown as { removeEventListener: () => void }).removeEventListener = () => {};
}
if (typeof globalThis.document === 'undefined') {
  const mkEl = (): Record<string, unknown> => ({
    className: '',
    textContent: '',
    innerHTML: '',
    style: { setProperty: () => {} },
    dataset: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    append: () => {},
    appendChild: () => {},
    remove: () => {},
    setAttribute: () => {},
    removeAttribute: () => {},
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    content: { get firstElementChild() { return mkEl(); } },
    getContext: () => ({ clearRect: () => {}, fillRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, arc: () => {}, fill: () => {}, fillText: () => {}, save: () => {}, restore: () => {} }),
  });
  (globalThis as unknown as { document: unknown }).document = {
    createElement: mkEl,
    createElementNS: mkEl,
    body: mkEl(),
  };
}

interface TestHarness {
  ctx: Ctx;
  prog: ReturnType<typeof createProgression> & { loadout: Loadout };
  time: { dt: number; realDt: number; playerDt: number; realElapsed: number; scale: number; pushScale: ReturnType<typeof vi.fn>; popScale: ReturnType<typeof vi.fn>; hitStop: ReturnType<typeof vi.fn> };
  player: {
    position: THREE.Vector3;
    eye: THREE.Vector3;
    velocity: THREE.Vector3;
    yaw: number;
    grounded: boolean;
    alive: boolean;
    health: number;
    maxHealth: number;
    armor: number;
    armorCap: number;
    jumpJet: boolean;
    jetFuel: number;
    jetFuelMax: number;
    dashCharges: number;
    stealthScale: number;
    keepMomentum: boolean;
    modifiers: { speed: number; damageTaken: number; invulnerable: boolean; infiniteDash: boolean };
    heal: (n: number) => void;
    addArmor: (n: number) => void;
  };
  weapons: {
    current: string;
    grenades: number;
    ammoReserve: number;
    ammoMaxReserve: number;
    ammoAdded: number;
    modifiers: {
      damage: number; fireRate: number; bottomlessMag: boolean; pellets: number;
      explosiveRounds: boolean; blastRadius: number; instakillBlast: boolean; akimbo: boolean;
      ricochet: number; shockRounds: boolean; alwaysSever: boolean; tracer: string | null;
      shotLayers: string[]; nextShotMult?: number; meleeSpeed?: number; meleeDamage?: number;
      blastDamage?: number; deadeyeArmed?: boolean;
    };
    ammo: () => { mag: number; magSize: number; reserve: number; maxReserve: number };
    addAmmo: (frac: number) => void;
    addGrenades: (n: number) => void;
    refillMagazines: ReturnType<typeof vi.fn>;
  };
  tagged: Set<number>;
  scrambled: Set<number>;
  chipCharges: Array<{ id: ChipId; seconds: number; share: number }>;
  chargeAll: number[];
  fittedChips: Set<ChipId>;
  phaseState: { active: boolean; breaking: boolean; remaining: number };
  enemiesAlive: EnemyInstance[];
  damageApplied: Array<{ uid: number; amount: number; source: string }>;
  remotes: Array<{ position: THREE.Vector3; alive: boolean }>;
  step: (dt?: number) => void;
  makeEnemy: (uid: number, x?: number, z?: number) => EnemyInstance;
  kill: (enemy: EnemyInstance, overrides?: Partial<KillEvent>) => void;
}

function makeHarness(withCoop = false): TestHarness {
  const events = new EventBus<GameEvents>();
  const time = {
    dt: 0.016,
    realDt: 0.016,
    playerDt: 0.016,
    realElapsed: 100,
    scale: 1,
    pushScale: vi.fn(),
    popScale: vi.fn(),
    hitStop: vi.fn(),
  };

  const player = {
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.6, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    grounded: true,
    alive: true,
    health: 100,
    maxHealth: 100,
    armor: 50,
    armorCap: 200,
    jumpJet: true,
    jetFuel: 1.0,
    jetFuelMax: 3.0,
    dashCharges: 0,
    stealthScale: 1,
    keepMomentum: false,
    modifiers: { speed: 1, damageTaken: 1, invulnerable: false, infiniteDash: false },
    heal(n: number) { this.health = Math.min(this.maxHealth, this.health + n); },
    addArmor(n: number) { this.armor = Math.min(this.armorCap, this.armor + n); },
  };

  const weapons = {
    current: 'rifle',
    grenades: 2,
    ammoReserve: 60,
    ammoMaxReserve: 120,
    ammoAdded: 0,
    modifiers: {
      damage: 1, fireRate: 1, bottomlessMag: false, pellets: 1,
      explosiveRounds: false, blastRadius: 1, instakillBlast: false, akimbo: false,
      ricochet: 0, shockRounds: false, alwaysSever: false, tracer: null as string | null,
      shotLayers: [] as string[],
    },
    ammo() { return { mag: 20, magSize: 30, reserve: this.ammoReserve, maxReserve: this.ammoMaxReserve }; },
    addAmmo(frac: number) { this.ammoAdded += frac; this.ammoReserve = Math.min(this.ammoMaxReserve, this.ammoReserve + Math.round(this.ammoMaxReserve * frac)); },
    addGrenades(n: number) { this.grenades = Math.min(6, this.grenades + n); },
    refillMagazines: vi.fn(),
  };

  const tagged = new Set<number>();
  const scrambled = new Set<number>();
  const chipCharges: Array<{ id: ChipId; seconds: number; share: number }> = [];
  const chargeAll: number[] = [];
  const fittedChips = new Set<ChipId>(['tag']);
  const phaseState = { active: false, breaking: false, remaining: 0 };
  const enemiesAlive: EnemyInstance[] = [];
  const damageApplied: Array<{ uid: number; amount: number; source: string }> = [];
  const remotes: Array<{ position: THREE.Vector3; alive: boolean }> = [];

  const ctx = makeCtx({
    events,
    time: time as unknown as Ctx['time'],
    player: player as unknown as Ctx['player'],
    weapons: weapons as unknown as Ctx['weapons'],
    waves: { phase: 'combat', wave: 3 } as unknown as Ctx['waves'],
    hud: { banner: vi.fn(), callout: vi.fn(), killFeed: vi.fn(), float: vi.fn(), floatText: vi.fn(), feed: vi.fn(), marker: vi.fn() } as unknown as Ctx['hud'],
    fx: { arc: vi.fn(), ring: vi.fn(), muzzle: vi.fn(), impact: vi.fn(), explosion: vi.fn() } as unknown as Ctx['fx'],
    combat: { explode: vi.fn() } as unknown as Ctx['combat'],
    campaign: { provide: () => {} } as unknown as Ctx['campaign'],
    physics: {
      R: { Ray: class { constructor(public origin: unknown, public dir: unknown) {} } },
      world: { castRay: () => null },
    } as unknown as Ctx['physics'],
    enemies: {
      get alive() { return enemiesAlive; },
      applyDamage: vi.fn((enemy: EnemyInstance, info: DamageInfo) => {
        damageApplied.push({ uid: enemy.uid, amount: info.amount, source: info.source });
      }),
    } as unknown as Ctx['enemies'],
    contracts: {
      chips: {
        rack: { fitted: fittedChips },
        get current(): ChipId { return [...fittedChips][0] ?? 'tag'; },
        chargeChip: (id: ChipId, seconds: number, share = 0) => { chipCharges.push({ id, seconds, share }); },
        chargeAllFitted: (fraction: number) => { chargeAll.push(fraction); },
        tag: {
          isTagged: (uid: number) => tagged.has(uid),
          tagEnemy: (e: EnemyInstance) => { tagged.add(e.uid); return true; },
        },
        scramble: {
          isScrambled: (uid: number) => scrambled.has(uid),
        },
        phase: {
          get active() { return phaseState.active; },
          get breaking() { return phaseState.breaking; },
          extend: (sec: number) => { phaseState.remaining += sec; phaseState.active = true; },
        },
      },
    } as unknown as Ctx['contracts'],
    coop: (withCoop ? {
      hosting: true,
      world: {
        notMine: () => false,
        get remotes() { return remotes; },
      },
    } : undefined) as unknown as Ctx['coop'],
  });

  const prog = createProgression(ctx) as ReturnType<typeof createProgression> & { loadout: Loadout };
  ctx.progression = prog;
  prog.init!(ctx);

  const makeEnemy = (uid: number, x = 5, z = 0): EnemyInstance => ({
    uid,
    alive: true,
    frozen: 0,
    health: 100,
    maxHealth: 100,
    position: new THREE.Vector3(x, 0, z),
    center: new THREE.Vector3(x, 1, z),
    head: new THREE.Vector3(x, 1.7, z),
    radius: 0.5,
    height: 1.8,
    kind: 'trooper',
    def: { name: 'Trooper', score: 100, maxHealth: 100 },
  } as unknown as EnemyInstance);

  const step = (dt = 0.05) => {
    time.dt = dt;
    time.realDt = dt;
    time.playerDt = dt;
    time.realElapsed += dt;
    prog.update!();
  };

  const kill = (enemy: EnemyInstance, overrides: Partial<KillEvent> = {}) => {
    const ev: KillEvent = {
      enemy,
      damage: { amount: 100, from: player.position.clone(), type: 'bullet', source: 'rifle', hitPoint: enemy.center.clone() },
      headshot: false,
      gibbed: false,
      sliced: false,
      severed: 0,
      explosionId: null,
      playerAirborne: false,
      playerSpeed: 8,
      ...overrides,
    } as KillEvent;
    events.emit('enemy:killed', ev);
  };

  return {
    ctx, prog, time, player, weapons, tagged, scrambled, chipCharges, chargeAll, fittedChips, phaseState,
    enemiesAlive, damageApplied, remotes, step, makeEnemy, kill,
  };
}

describe('Phase 5: 12 New Streak Implants', () => {
  it('SLOWMO only triggers when fitted (no longer forced core) and scales with Mk II/III', () => {
    const h = makeHarness();
    // Owned by default, NOT fitted!
    expect(h.prog.loadout.owned.has('slowmo')).toBe(true);
    expect(h.prog.loadout.fitted.has('slowmo')).toBe(false);

    for (let i = 1; i <= 3; i++) {
      h.time.realElapsed += 0.5;
      h.kill(h.makeEnemy(i), { headshot: true });
    }
    expect(h.prog.isActive('slowmo')).toBe(false);

    // Fit SLOWMO & upgrade to Mk III (1.5x duration = 7.5 s, 20 s rearm).
    h.prog.loadout.fit('slowmo', true);
    h.prog.loadout.setTier('slowmo', 3);
    for (let i = 4; i <= 6; i++) {
      h.time.realElapsed += 0.5;
      h.kill(h.makeEnemy(i), { headshot: true });
    }
    expect(h.prog.isActive('slowmo')).toBe(true);
    const fx = h.prog.effects.find(e => e.id === 'slowmo')!;
    expect(fx.duration).toBeCloseTo(7.5, 2);
    expect(h.time.pushScale).toHaveBeenCalledWith('slowmo', 0.25, 0.18, 0.4);
  });

  it('Interrogator refills lowest resource fraction on prisoner question/capture without changing capture rules', () => {
    const h = makeHarness();
    h.prog.loadout.fit('interrogator', true);
    h.player.health = 90; // 0.9
    h.player.armor = 10; // 0.05 (lowest!)
    h.weapons.ammoReserve = 100; // 0.83
    h.ctx.events.emit('prisoner:questioned', { enemy: h.makeEnemy(1), truthful: true });
    expect(h.prog.isActive('interrogator')).toBe(true);
    expect(h.player.armor).toBe(55); // +45 armour
  });

  it('Dive Bomber triggers on 2 airborne kills and refills 45% jet fuel + 1 dash charge (Aerial Refuel synergy)', () => {
    const h = makeHarness();
    h.prog.loadout.fit('diveBomber', true);
    h.player.jetFuel = 0.5;
    h.player.dashCharges = 0;
    h.kill(h.makeEnemy(1), { playerAirborne: true });
    h.kill(h.makeEnemy(2), { playerAirborne: true });
    expect(h.prog.isActive('diveBomber')).toBe(true);
    expect(h.player.jetFuel).toBeCloseTo(0.5 + 3.0 * 0.45, 2);
    expect(h.player.dashCharges).toBe(1);
  });

  it('Frenzy heals +12 HP on melee kills, triggers Frenzy Charge at 5 melee kills, and lunges on slash', () => {
    const h = makeHarness();
    h.prog.loadout.fit('frenzy', true);
    h.player.health = 40;
    for (let i = 1; i <= 5; i++) {
      h.kill(h.makeEnemy(i), { damage: { amount: 90, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'melee', source: 'sword' } });
    }
    expect(h.player.health).toBe(100);
    expect(h.prog.isActive('frenzy')).toBe(true);
    h.step();
    // bloodthirst (default fitted) + frenzy = 2pc Abattoir (+15% melee speed) * Frenzy (+35% melee speed)
    expect(h.weapons.modifiers.meleeSpeed).toBeCloseTo(1.35 * 1.15, 2);
    expect(h.weapons.modifiers.meleeDamage).toBeCloseTo(1.4, 2);

    h.player.velocity.set(0, 0, 0);
    h.ctx.events.emit('weapon:fired', { weapon: 'sword' } as never);
    expect(h.player.velocity.length()).toBeGreaterThan(5);
  });

  it('Demolitions triggers on 3 explosive kills, restores +1 grenade and +20% blast damage', () => {
    const h = makeHarness();
    h.prog.loadout.fit('demolitions', true);
    h.weapons.grenades = 1;
    for (let i = 1; i <= 3; i++) {
      h.kill(h.makeEnemy(i), {
        explosionId: i,
        damage: { amount: 150, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'explosive', source: 'grenade' },
      });
    }
    expect(h.prog.isActive('demolitions')).toBe(true);
    expect(h.weapons.grenades).toBe(2);
    h.step();
    expect(h.weapons.modifiers.blastDamage).toBeCloseTo(1.2, 2);
  });

  it('Executioner transfers Tag to nearest untagged enemy within 24 m and adds +15% fire rate', () => {
    const h = makeHarness();
    h.prog.loadout.fit('executioner', true);
    const e1 = h.makeEnemy(1, 5, 0);
    const e2 = h.makeEnemy(2, 12, 0); // 7 m away
    const e3 = h.makeEnemy(3, 50, 0); // > 24 m away
    h.enemiesAlive.push(e1, e2, e3);
    h.tagged.add(1);

    h.kill(e1);
    expect(h.prog.isActive('executioner')).toBe(true);
    expect(h.tagged.has(2)).toBe(true);
    expect(h.tagged.has(3)).toBe(false);
    h.step();
    expect(h.weapons.modifiers.fireRate).toBeCloseTo(1.15, 2);
  });

  it('Deadeye arms on 3 consecutive headshots, resets on body hit, and pierces line on hit', () => {
    const h = makeHarness();
    h.prog.loadout.fit('deadeye', true);
    const e1 = h.makeEnemy(1, 0, -10);
    const e2 = h.makeEnemy(2, 0, -18);
    h.enemiesAlive.push(e1, e2);

    // 2 headshots then a body shot resets chain!
    h.kill(h.makeEnemy(10), { headshot: true });
    h.kill(h.makeEnemy(11), { headshot: true });
    h.ctx.events.emit('enemy:hit', {
      enemy: e1,
      damage: { amount: 25, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'bullet', source: 'rifle' },
      result: { headshot: false, killed: false, damage: 25 } as never,
    });
    expect((h.prog as unknown as { streaks: { deadeyeChain: number } }).streaks.deadeyeChain).toBe(0);

    // Now 3 consecutive headshots arm Deadeye.
    h.kill(h.makeEnemy(12), { headshot: true });
    h.kill(h.makeEnemy(13), { headshot: true });
    h.kill(h.makeEnemy(14), { headshot: true });
    expect(h.prog.isActive('deadeye')).toBe(true);

    // Shooting e1 pierces through to e2 in line behind it! weapon:fired comes before the ray, and ends the effect.
    h.ctx.events.emit('weapon:fired', { weapon: 'rifle' } as never);
    expect(h.prog.isActive('deadeye')).toBe(false);
    h.ctx.events.emit('enemy:hit', {
      enemy: e1,
      damage: { amount: 50, point: e1.center.clone(), dir: new THREE.Vector3(1, 0, 0), force: 0, type: 'bullet', source: 'rifle' },
      result: { headshot: false, killed: false, damage: 50 } as never,
    });
    expect(h.damageApplied.some(d => d.uid === 2 && d.source === 'deadeye_pierce' && d.amount >= 50)).toBe(true);
    // One pierce per armed round.
    h.damageApplied.length = 0;
    h.ctx.events.emit('enemy:hit', {
      enemy: e1,
      damage: { amount: 50, point: e1.center.clone(), dir: new THREE.Vector3(1, 0, 0), force: 0, type: 'bullet', source: 'rifle' },
      result: { headshot: false, killed: false, damage: 50 } as never,
    });
    expect(h.damageApplied.some(d => d.source === 'deadeye_pierce')).toBe(false);
  });

  it('Deadeye arms a 1.6x next shot, keeps it for the weapon to spend, and takes it back if unspent', () => {
    const h = makeHarness();
    h.prog.loadout.fit('deadeye', true);
    for (let i = 1; i <= 3; i++) h.kill(h.makeEnemy(i), { headshot: true });
    h.step();
    expect(h.weapons.modifiers.nextShotMult).toBeCloseTo(1.6, 3);
    // The shot leaves: the effect ends but the multiplier stays for the weapon to read in the same call.
    h.ctx.events.emit('weapon:fired', { weapon: 'rifle' } as never);
    expect(h.weapons.modifiers.nextShotMult).toBeCloseTo(1.6, 3);
    // The weapon never spent it (a rocket): the next frame takes it back.
    h.step();
    expect(h.weapons.modifiers.nextShotMult).toBeUndefined();
  });

  it('Deadeye leaves a Phase 3x shot alone', () => {
    const h = makeHarness();
    h.prog.loadout.fit('deadeye', true);
    h.weapons.modifiers.nextShotMult = 3;
    for (let i = 1; i <= 3; i++) h.kill(h.makeEnemy(i), { headshot: true });
    h.step();
    expect(h.weapons.modifiers.nextShotMult).toBe(3);
    h.ctx.events.emit('weapon:fired', { weapon: 'rifle' } as never);
    h.step();
    expect(h.weapons.modifiers.nextShotMult).toBe(3);
  });

  it('Reputation triggers on 2 brutal kills and shocks outpost witness morale (extended by Compliance 2pc)', () => {
    const h = makeHarness();
    h.prog.loadout.fit('reputation', true);
    const witness = h.makeEnemy(20, 15, 0);
    const soldier = { morale: 60, fate: undefined as string | undefined };
    enlist(witness as never, soldier as never);
    h.enemiesAlive.push(witness);

    h.kill(h.makeEnemy(1, 4, 0), { gibbed: true });
    h.kill(h.makeEnemy(2, 4, 0), { sliced: true });
    expect(h.prog.isActive('reputation')).toBe(true);
    expect(soldier.morale).toBeLessThan(60);
  });

  it('Rampage triggers on >=35 damage taken and scales damage up to 2.0x at low HP', () => {
    const h = makeHarness();
    h.prog.loadout.fit('rampage', true);
    h.step();
    h.player.health = 20; // lost 80 HP (< 55% and >= 35 dmg)
    h.step();
    expect(h.prog.isActive('rampage')).toBe(true);
    expect(h.weapons.modifiers.damage).toBeCloseTo(2.0, 2);
  });

  it('Unseen triggers on stealth kill, extends Phase +1.5 s, refills +40% mag, +25% move speed (Ghost Loop)', () => {
    const h = makeHarness();
    h.prog.loadout.fit('unseen', true);
    h.fittedChips.add('phase');
    h.phaseState.active = true;
    h.phaseState.remaining = 2.0;

    h.kill(h.makeEnemy(1));
    expect(h.prog.isActive('unseen')).toBe(true);
    expect(h.phaseState.remaining).toBeCloseTo(3.5, 2);
    expect(h.weapons.ammoAdded).toBeCloseTo(0.4, 2);
    h.step();
    expect(h.player.modifiers.speed).toBeCloseTo(1.25, 2);
  });

  it('Momentum triggers on 3 high-speed kills (>15 m/s) and sets player.keepMomentum = true', () => {
    const h = makeHarness();
    h.prog.loadout.fit('momentum', true);
    for (let i = 1; i <= 3; i++) {
      h.kill(h.makeEnemy(i), { playerSpeed: 18 });
    }
    expect(h.prog.isActive('momentum')).toBe(true);
    h.step();
    expect(h.player.keepMomentum).toBe(true);
  });

  it('Squad Leader triggers on 3 rapid kills and charges active Brain Chip +20% solo', () => {
    const h = makeHarness();
    h.prog.loadout.fit('squadLeader', true);
    for (let i = 1; i <= 3; i++) {
      h.kill(h.makeEnemy(i));
    }
    expect(h.prog.isActive('squadLeader')).toBe(true);
    // Every fitted brain chip is charged, not only the Focus meter.
    expect(h.chargeAll).toEqual([0.2]);
  });

  it('Squad Leader solo wants 3 kills inside 4 s, not 5', () => {
    const h = makeHarness();
    h.prog.loadout.fit('squadLeader', true);
    h.kill(h.makeEnemy(1));
    h.time.realElapsed += 2.2;
    h.kill(h.makeEnemy(2));
    h.time.realElapsed += 2.2; // 4.4 s from the first: too slow
    h.kill(h.makeEnemy(3));
    expect(h.prog.isActive('squadLeader')).toBe(false);
    h.time.realElapsed += 1;
    h.kill(h.makeEnemy(4));
    h.time.realElapsed += 1;
    h.kill(h.makeEnemy(5)); // 4, 5, 3 within 4.4... 3 at -3.2, 4 at -1, 5 at 0: inside 4 s
    expect(h.prog.isActive('squadLeader')).toBe(true);
  });
});

describe('Phase 5: Mk II/III Scaling, Maker Sets, Synergies & HUD Progress', () => {
  it('Mk II & Mk III scale Blood Thirst duration (10 -> 12.5 -> 15 s), damage, and trim rearm (30 -> 25 -> 20 s)', () => {
    const h = makeHarness();
    h.prog.loadout.setTier('bloodthirst', 2);
    h.prog.grant('bloodthirst');
    h.step(0.01);
    expect(h.prog.effects.find(e => e.id === 'bloodthirst')!.duration).toBeCloseTo(12.5, 2);
    expect(h.weapons.modifiers.damage).toBeCloseTo(2.15, 2);

    // Expire Blood Thirst Mk II -> rearm should be 25 s (not 30 s).
    h.step(13);
    expect(h.prog.isActive('bloodthirst')).toBe(false);
    const pill = h.prog.streakProgress!.find(p => p.id === 'bloodthirst');
    expect(pill).toBeDefined();
    expect(pill!.rearming).toBeGreaterThan(23);
    expect(pill!.rearming).toBeLessThanOrEqual(25.1);
  });

  it('Abattoir 3pc heals +8 HP and extends active Abattoir streak by +1.5 s on limb sever', () => {
    const h = makeHarness();
    h.prog.loadout.openSlot('streak');
    h.prog.loadout.fit('butcher', true);
    h.prog.loadout.fit('frenzy', true);
    // bloodthirst + butcher + frenzy = 3pc Abattoir!
    h.prog.grant('bloodthirst');
    h.step(4.0);
    const before = h.prog.effects.find(e => e.id === 'bloodthirst')!.remaining;
    h.player.health = 70;

    h.ctx.events.emit('enemy:severed', {
      enemy: h.makeEnemy(1),
      damage: { amount: 40, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'bullet', source: 'rifle' },
    } as never);
    expect(h.player.health).toBe(78);
    expect(h.prog.effects.find(e => e.id === 'bloodthirst')!.remaining).toBeCloseTo(before + 1.5, 2);
  });

  it('Kiln 2pc boosts blast radius +20%, Aetherlift 3pc boosts airborne damage +25%, Kinesis 3pc refunds 35% dash on >16 m/s kill', () => {
    const h = makeHarness();
    h.prog.loadout.openSlot('streak');
    h.prog.loadout.openSlot('hardware');
    h.prog.loadout.fit('demolitions', true);
    h.prog.loadout.fit('blastBoots', true); // Kiln 2pc
    h.step();
    expect(h.weapons.modifiers.blastRadius).toBeCloseTo(1.2, 2);

    // Kinesis 3pc (overdrive + momentum + magBoots)
    h.prog.loadout.openSlot('streak');
    h.prog.loadout.fit('demolitions', false);
    h.prog.loadout.fit('bloodthirst', false);
    h.prog.loadout.fit('overdrive', true);
    h.prog.loadout.fit('momentum', true);
    h.prog.loadout.fit('magBoots', true);
    h.player.dashCharges = 0.5;
    h.kill(h.makeEnemy(99), { playerSpeed: 19 });
    expect(h.player.dashCharges).toBeCloseTo(0.85, 2);
  });

  it('Vernier 3pc deals +25% bonus hit damage to Tagged enemies and charges Tag chip on headshot', () => {
    const h = makeHarness();
    h.prog.loadout.openSlot('streak');
    h.prog.loadout.fit('deadeye', true);
    h.prog.loadout.fit('executioner', true); // + fitted chip 'tag' = 3pc Vernier!
    h.step();
    const target = h.makeEnemy(50);
    h.tagged.add(50);

    h.ctx.events.emit('enemy:hit', {
      enemy: target,
      damage: { amount: 100, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'bullet', source: 'rifle' },
      result: { headshot: true, killed: false, damage: 100 } as never,
    });
    // +20% (Vernier 2pc headshot) + +25% (Vernier 3pc tagged) = +45 bonus damage!
    expect(h.damageApplied.some(d => d.uid === 50 && Math.abs(d.amount - 45) < 0.01)).toBe(true);
    expect(h.chipCharges.some(c => c.id === 'tag' && c.seconds >= 1.0)).toBe(true);
  });

  it('Chain Cook-Off synergy credits Cook Off kills toward Chain Reaction', () => {
    const h = makeHarness();
    h.prog.loadout.fit('chainReaction', true);
    h.fittedChips.add('cookOff');
    h.step();
    for (let i = 1; i <= 4; i++) {
      h.kill(h.makeEnemy(i), {
        explosionId: null,
        damage: { amount: 160, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'explosive', source: 'cook_off' },
      });
    }
    expect(h.prog.isActive('chainReaction')).toBe(true);
  });

  it('streakProgress exposes live HUD counts (e.g. BUTCHER 3/5 and BLOOD THIRST 2/4)', () => {
    const h = makeHarness();
    h.prog.loadout.fit('butcher', true);
    // 2 kills -> BLOOD THIRST 2/4
    h.kill(h.makeEnemy(1));
    h.kill(h.makeEnemy(2));
    // 3 severs -> BUTCHER 3/5
    for (let i = 10; i < 13; i++) {
      h.ctx.events.emit('enemy:severed', {
        enemy: h.makeEnemy(i),
        damage: { amount: 30, point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 0, type: 'bullet', source: 'rifle' },
      } as never);
    }
    const list = h.prog.streakProgress!;
    const bt = list.find(p => p.id === 'bloodthirst');
    const bu = list.find(p => p.id === 'butcher');
    expect(bt).toMatchObject({ current: 2, need: 4, rearming: 0 });
    expect(bu).toMatchObject({ current: 3, need: 5, rearming: 0 });
  });
});

describe('Phase 5 review fixes', () => {
  it('HUD progress rows are pooled: a second read gives back the same objects', () => {
    const h = makeHarness();
    h.prog.loadout.fit('deadeye', true);
    h.kill(h.makeEnemy(1), { headshot: true });
    const a = (h.prog as unknown as { streakProgress: Array<{ id: string; current: number }> }).streakProgress;
    expect(a.length).toBeGreaterThan(0);
    const first = a[0]!;
    const b = (h.prog as unknown as { streakProgress: unknown[] }).streakProgress;
    expect(b[0]).toBe(first);
    expect(first.current).toBe(1);
  });

  it('boot does not overwrite the remembered loadout; a later change does', () => {
    const store = new Map<string, string>();
    const set = vi.fn((k: string, v: string) => { store.set(k, v); });
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: set, removeItem: () => {},
    };
    try {
      store.set('op2.implants.worn', JSON.stringify(['frenzy']));
      const h = makeHarness();
      expect(set).not.toHaveBeenCalled();
      expect(store.get('op2.implants.worn')).toBe(JSON.stringify(['frenzy']));
      h.prog.loadout.fit('deadeye', true);
      expect(set).toHaveBeenCalled();
    } finally {
      delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
    }
  });

  it('subscribes to the brain chip rack once it exists, and Maker Set bonuses follow a fitted chip', () => {
    const h = makeHarness();
    const listeners: Array<() => void> = [];
    const rack = { fitted: [] as ChipId[], onChange: (fn: () => void) => { listeners.push(fn); } };
    (h.ctx.contracts as unknown as { chips: { rack: unknown } }).chips.rack = rack;
    h.prog.loadout.openSlot('streak');
    h.prog.loadout.fit('deadeye', true);
    h.prog.loadout.fit('executioner', true);
    h.step();
    h.step();
    expect(listeners.length).toBe(1);
    const streaks = (h.prog as unknown as { streaks: { hasMaker(m: string, n: 2 | 3): boolean } }).streaks;
    expect(streaks.hasMaker('vernier', 3)).toBe(false);
    rack.fitted.push('tag');
    for (const fn of listeners) fn();
    expect(streaks.hasMaker('vernier', 3)).toBe(true);
  });

  it('player text says brain chip, never a bare chip', async () => {
    const { IMPLANTS } = await import('./implants');
    const bad = /(?<!brain )\bchips?\b/i;
    for (const def of Object.values(IMPLANTS)) {
      const d = def as unknown as Record<string, unknown>;
      for (const v of Object.values(d)) if (typeof v === 'string') expect(v, def.id).not.toMatch(bad);
    }
    const { MAKERS } = await import('./implants');
    for (const m of Object.values(MAKERS)) {
      for (const v of Object.values(m)) if (typeof v === 'string') expect(v, m.id).not.toMatch(bad);
    }
  });
});

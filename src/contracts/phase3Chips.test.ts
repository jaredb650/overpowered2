/**
 * Implants v2 Phase 3 tests: all 9 remaining Brain Chips
 * (Decoy, Phase, Bulwark, Blink, Uplink, Bloodhound, Cook Off, Dread, Strafing Run).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import type { EnemyInstance } from '../core/gameplay';
import { Loadout } from '../progression/implants';
import { Chips } from './chips';
import {
  BloodhoundChip, COOK_OFF_CAP, CookOffChip, DreadChip, STRAFING_MAX_PER_FRAME, StrafingRunChip,
} from './chipsCombat';
import {
  BLINK_RANGE, BLINK_RANGE_VECTOR, BULWARK_HP, BULWARK_MAX_WALLS, BlinkChip, BulwarkChip, DecoyChip,
  PHASE_AMBUSH_MULT, PHASE_DURATION, PhaseChip, UPLINK_CHARGE_SHARE, UplinkChip,
} from './chipsTactical';
import { Sonar } from './sonar';
import { TagChip } from './tag';

interface MockEnemy extends EnemyInstance {
  quarry?: unknown;
  stagger?: number;
  tankBlown?: boolean;
  bleed?: number;
}

function makeEnemy(uid: number, pos: [number, number, number], over: Partial<MockEnemy> = {}): MockEnemy {
  const mesh = new THREE.Mesh();
  const p = new THREE.Vector3(...pos);
  return {
    uid,
    id: 'trooper',
    position: p.clone(),
    velocity: new THREE.Vector3(),
    center: p.clone().add(new THREE.Vector3(0, 1, 0)),
    yaw: 0,
    health: 100,
    maxHealth: 100,
    armor: 0,
    alive: true,
    score: 100,
    isBoss: false,
    frozen: 0,
    burning: 0,
    machine: false,
    bolted: 0,
    char: { mesh, root: new THREE.Group(), bones: [], rig: {} as never, severed: new Set() } as never,
    ...over,
  };
}

function makeRig() {
  const events = new EventBus<GameEvents>();
  const alive: MockEnemy[] = [];
  const explosions: { center: THREE.Vector3; radius: number; damage: number; source: string }[] = [];
  const damages: { enemy: EnemyInstance; amount: number; source: string }[] = [];
  const highlights: { color: unknown; count: number }[] = [];
  const loadout = new Loadout();
  let healed = 0;
  let teleportedTo: THREE.Vector3 | null = null;
  let teleportKept: boolean | undefined;
  let wallHitDist: number | null = null;

  const player = {
    alive: true,
    grounded: true,
    dashing: false,
    speed: 0,
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.7, 0),
    forward: new THREE.Vector3(0, 0, -1),
    modifiers: { speed: 1, jump: 1, damageTaken: 1, invulnerable: false },
    heal: (n: number) => { healed += n; },
    velocity: new THREE.Vector3(0, 0, 0),
    shotBlocker: null as ((d: unknown) => boolean) | null,
    teleport: (p: THREE.Vector3, _yaw?: number, keep?: boolean) => {
      teleportKept = keep;
      teleportedTo = p.clone();
      player.position.copy(p);
      player.eye.set(p.x, p.y + 1.7, p.z);
    },
  };

  const weapons = { modifiers: {} as { nextShotMult?: number } };

  const ctx = {
    events,
    time: { playerDt: 1 / 60, dt: 1 / 60, realDt: 1 / 60, elapsed: 10, slowmo: 1 },
    input: { pressed: () => false, isDown: () => false, released: () => false, labelFor: () => 'T' },
    player,
    weapons,
    world: { bounds: new THREE.Box3(new THREE.Vector3(-40, 0, -40), new THREE.Vector3(40, 20, 40)) },
    physics: {
      raycast: (_o: THREE.Vector3, d: THREE.Vector3, max: number) => {
        if (d.y < -0.5) return { distance: 1.5, point: new THREE.Vector3(0, 0, 0) };
        if (wallHitDist !== null && wallHitDist <= max) return { distance: wallHitDist, point: new THREE.Vector3(0, 1.7, -wallHitDist) };
        return null;
      },
    },
    render: {
      scene: new THREE.Scene(),
      sweep: vi.fn(),
      highlight: (meshes: readonly THREE.Object3D[], color: unknown) => {
        highlights.push({ color, count: meshes.length });
      },
    },
    audio: { play: vi.fn() },
    hud: { callout: vi.fn(), feed: vi.fn(), floatText: vi.fn() },
    combat: {
      explode: (center: THREE.Vector3, spec: { radius: number; damage: number; source: string }) => {
        explosions.push({ center, ...spec });
      },
    },
    gore: { downed: () => null },
    progression: { loadout },
    enemies: {
      get alive() { return alive; },
      get remaining() { return alive.filter(e => e.alive).length; },
      applyDamage: (enemy: EnemyInstance, d: { amount: number; source: string }) => {
        damages.push({ enemy, amount: d.amount, source: d.source });
        enemy.health = Math.max(0, enemy.health - d.amount);
        if (enemy.health <= 0) enemy.alive = false;
        return { killed: !enemy.alive, dealt: d.amount };
      },
    },
    contracts: {},
  } as unknown as Ctx;

  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  const tag = new TagChip(ctx, chips);
  const decoy = new DecoyChip(ctx, chips);
  const phase = new PhaseChip(ctx, chips);
  const bulwark = new BulwarkChip(ctx, chips);
  const blink = new BlinkChip(ctx, chips);
  const uplink = new UplinkChip(ctx, chips, sonar, tag);
  const bloodhound = new BloodhoundChip(ctx, chips);
  const cookOff = new CookOffChip(ctx, chips);
  const dread = new DreadChip(ctx, chips);
  const strafingRun = new StrafingRunChip(ctx, chips);

  return {
    ctx, events, player, weapons, loadout, alive, explosions, damages, highlights,
    sonar, chips, tag, decoy, phase, bulwark, blink, uplink, bloodhound, cookOff, dread, strafingRun,
    get healed() { return healed; },
    get teleportedTo() { return teleportedTo; },
    get teleportKept() { return teleportKept; },
    setWallDist(d: number | null) { wallHitDist = d; },
  };
}

describe('Phase 3 Tactical Brain Chips', () => {
  it('Decoy taunts enemies, explodes with Volatile Decoy synergy, and spawns twin with Phantom 3pc', () => {
    const r = makeRig();
    const e = makeEnemy(1, [0, 0, -10]);
    r.alive.push(e);

    // Equip Blast Boots for Volatile Decoy synergy + 3 Phantom pieces (decoy + phase + cloakWeave).
    r.loadout.openSlot('hardware');
    r.loadout.grant('blastBoots'); r.loadout.fit('blastBoots', true);
    r.loadout.grant('cloakWeave'); r.loadout.fit('cloakWeave', true);
    r.chips.rack.openSlot();
    r.chips.rack.grant('decoy'); r.chips.rack.fit('decoy', true);
    r.chips.rack.grant('phase'); r.chips.rack.fit('phase', true);

    expect(r.decoy.activate()).toBe(true);
    expect(r.decoy.clones).toHaveLength(2); // Phantom 3pc twin hologram!

    r.decoy.update(0.1);
    // Every enemy within the taunt radius takes the hologram for the player (EnemyManager asks the registry each frame).
    expect(r.ctx.decoys!.pick(e.position)).toBe(r.decoy.clones[0]!.quarryProxy);
    expect(r.ctx.decoys!.count).toBe(2);

    // Expire clones -> Volatile Decoy detonates explosions!
    r.decoy.update(11.0);
    expect(r.decoy.clones).toHaveLength(0);
    expect(r.explosions.filter(x => x.source === 'volatile_decoy')).toHaveLength(2);
    expect(r.ctx.decoys!.count).toBe(0);
    expect(r.ctx.decoys!.pick(e.position)).toBeNull();
  });

  it('Decoy proxy answers the real player getters, soaks damage, and ends (quarries freed, mesh gone) on death', () => {
    const r = makeRig();
    Object.setPrototypeOf(r.player, { get heading() { return 7; } });
    const e = makeEnemy(2, [0, 0, -10]);
    r.alive.push(e);
    expect(r.decoy.activate()).toBe(true);
    r.decoy.update(0.1);
    const proxy = r.decoy.clones[0]!.quarryProxy as unknown as { heading: number; alive: boolean; takeDamage(d: { amount: number }): void };
    expect(proxy.heading).toBe(7);
    expect(proxy.alive).toBe(true);
    proxy.takeDamage({ amount: 100 });
    expect(proxy.alive).toBe(true);
    proxy.takeDamage({ amount: 100 });
    expect(proxy.alive).toBe(false);

    const scene = r.ctx.render.scene;
    const before = scene.children.length;
    expect(before).toBeGreaterThan(0);
    r.events.emit('player:died', { source: 'x' } as never);
    r.chips.update();
    r.decoy.drop();
    expect(r.decoy.clones).toHaveLength(0);
    expect(r.ctx.decoys!.count).toBe(0);
    expect(scene.children.length).toBe(before - 1);
    expect(r.explosions).toHaveLength(0); // no volatile blast on a quiet drop
  });

  it('Phase grants 4 s invisibility, arms 3x ambush shot, breaks on weapon fire, and pauses when still with Nullform', () => {
    const r = makeRig();
    expect(r.phase.activate()).toBe(true);
    expect(r.phase.remaining).toBe(PHASE_DURATION);
    expect(r.weapons.modifiers.nextShotMult).toBe(PHASE_AMBUSH_MULT);

    // Equip Cloak Weave + Phase for Nullform synergy; standing still pauses drain for up to 2 s.
    r.loadout.grant('cloakWeave'); r.loadout.fit('cloakWeave', true);
    r.chips.rack.grant('phase'); r.chips.rack.fit('phase', true);
    r.player.speed = 0;
    r.phase.update(1.5);
    expect(r.phase.remaining).toBeCloseTo(PHASE_DURATION, 2);

    // Firing breaks cloak immediately.
    r.events.emit('weapon:fired', {} as never);
    expect(r.phase.active).toBe(false);
  });

  it('Phase is not broken, nor its ambush round spent, by a bayonet stab: only a shot does that', () => {
    const r = makeRig();
    r.phase.activate();
    // What the Furrow's bayonet sends (weapons/bayonet.ts): the rifle's id with a swing note.
    r.events.emit('weapon:fired', { weapon: 'furrow', note: { kind: 'swing' } } as never);
    expect(r.phase.active).toBe(true);
    expect(r.weapons.modifiers.nextShotMult).toBe(PHASE_AMBUSH_MULT);
    r.events.emit('weapon:fired', { weapon: 'furrow' } as never);
    expect(r.phase.active).toBe(false);
  });

  it('Phase ends on death (drop) and leaves no armed ambush behind', () => {
    const r = makeRig();
    r.phase.activate();
    expect(r.weapons.modifiers.nextShotMult).toBe(PHASE_AMBUSH_MULT);
    r.phase.drop();
    expect(r.phase.active).toBe(false);
    expect(r.weapons.modifiers.nextShotMult).toBeUndefined();
    expect((r.player.modifiers as { cloaked?: boolean }).cloaked).toBe(false);
  });

  it('Bulwark deploys one-way 600 HP shield wall that blocks enemy fire, lets player fire through, and caps at 1 wall (spec: one per player)', () => {
    const r = makeRig();
    expect(r.bulwark.activate()).toBe(true);
    expect(r.bulwark.walls).toHaveLength(1);
    expect(r.bulwark.walls[0]!.hp).toBe(BULWARK_HP);

    // Enemy in front (z = -12) shooting back at player (z = 0) across wall at z = -3.2 -> BLOCKED!
    expect(r.bulwark.interceptEnemyShot(new THREE.Vector3(0, 1.4, -12), new THREE.Vector3(0, 1.4, 0), 120)).toBe(true);
    expect(r.bulwark.walls[0]!.hp).toBe(BULWARK_HP - 120);

    // Player (z = 0) shooting out through the wall to z = -12 -> PASSES THROUGH (returns false)!
    expect(r.bulwark.interceptEnemyShot(new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 1.4, -12), 120)).toBe(false);

    // Cap at 1 wall: a new deploy replaces the old one.
    r.bulwark.activate();
    r.bulwark.activate();
    expect(r.bulwark.walls).toHaveLength(BULWARK_MAX_WALLS);
  });

  it('Bulwark absorbs enemy bullets and blasts through the player damage hook, not the player\'s own, and ends on drop', () => {
    const r = makeRig();
    expect(r.player.shotBlocker).toBeTypeOf('function');
    expect(r.bulwark.activate()).toBe(true);
    const wall = r.bulwark.walls[0]!;
    const far = new THREE.Vector3(0, 1.4, -12);
    expect(r.player.shotBlocker!({ amount: 80, from: far, type: 'bullet', source: 'crawler_casemate' })).toBe(true);
    expect(wall.hp).toBe(BULWARK_HP - 80);
    expect(r.player.shotBlocker!({ amount: 80, from: far, type: 'explosive', source: 'flak_gun' })).toBe(true);
    // The player's own rocket blast, melee, fire and shots from behind the wall are not blocked.
    expect(r.player.shotBlocker!({ amount: 80, from: far, type: 'explosive', source: 'rocket' })).toBe(false);
    expect(r.player.shotBlocker!({ amount: 80, from: far, type: 'fire', source: 'wreck_fire' })).toBe(false);
    expect(r.player.shotBlocker!({ amount: 80, from: new THREE.Vector3(0, 1.4, 5), type: 'bullet', source: 'x' })).toBe(false);
    expect(r.player.shotBlocker!({ amount: 80, from: new THREE.Vector3(30, 1.4, -12), type: 'bullet', source: 'x' })).toBe(false);
    // A shot that breaks the wall is gone; the next one passes.
    r.player.shotBlocker!({ amount: 1000, from: far, type: 'bullet', source: 'x' });
    r.bulwark.update(0.01);
    expect(r.bulwark.walls).toHaveLength(0);
    expect(r.player.shotBlocker!({ amount: 80, from: far, type: 'bullet', source: 'x' })).toBe(false);

    r.bulwark.activate();
    const scene = r.ctx.render.scene;
    const n = scene.children.length;
    r.bulwark.reset();
    r.events.emit('player:died', { source: 'x' } as never);
    expect(r.bulwark.walls).toHaveLength(0);
    expect(scene.children.length).toBe(n - 1);
  });

  it('Blink teleports 16 m along aim (19 m with Vector 2pc) and clamps safely short of walls', () => {
    const r = makeRig();
    expect(r.blink.activate()).toBe(true);
    expect(r.teleportedTo!.z).toBeCloseTo(-BLINK_RANGE, 1);

    // Reset and clamp to a wall 6 m ahead.
    r.player.teleport(new THREE.Vector3(0, 0, 0));
    r.setWallDist(6);
    expect(r.blink.activate()).toBe(true);
    expect(r.teleportKept).toBe(true); // momentum and view pitch go through
    expect(r.teleportedTo!.z).toBeCloseTo(-5.1, 1);

    // Vector 2pc increases Blink range to 19 m.
    r.setWallDist(null);
    r.player.teleport(new THREE.Vector3(0, 0, 0));
    r.chips.rack.grant('blink'); r.chips.rack.fit('blink', true);
    r.loadout.grant('longDash'); r.loadout.fit('longDash', true);
    expect(r.blink.range).toBe(BLINK_RANGE_VECTOR);
  });

  it('Blink keeps velocity; Warp Momentum adds +4 m/s along the exit heading', () => {
    const r = makeRig();
    r.player.velocity.set(3, 0, 0);
    r.blink.activate();
    expect(r.player.velocity.x).toBe(3);
    expect(r.player.velocity.z).toBe(0);

    r.chips.rack.grant('blink'); r.chips.rack.fit('blink', true);
    r.loadout.grant('momentum'); r.loadout.fit('momentum', true);
    r.player.velocity.set(0, 0, 0);
    r.blink.activate();
    expect(r.player.velocity.z).toBeCloseTo(-4, 5); // forward is -Z
    expect(r.player.velocity.x).toBeCloseTo(0, 5);
  });

  it('Uplink shares Sonar/Tag when fitted and restores 25% chip charge to nearby teammates on pulse', () => {
    const r = makeRig();
    r.chips.rack.openSlot();
    r.chips.rack.grant('uplink'); r.chips.rack.fit('uplink', true);
    r.chips.rack.grant('blink'); r.chips.rack.fit('blink', true);
    expect(r.uplink.teamShareActive).toBe(true);

    // Start cooldown on Sonar and verify Uplink trims it by 25%.
    r.sonar.update(true);
    const waitBefore = r.sonar.wait;
    expect(r.uplink.activate()).toBe(true);
    expect(r.sonar.wait).toBeCloseTo(waitBefore - r.sonar.limit * UPLINK_CHARGE_SHARE, 1);

    // Receive pulse from teammate within 24 m works; outside 24 m ignored.
    expect(r.uplink.receivePulse(new THREE.Vector3(10, 0, 0), 24, 0.25)).toBe(true);
    expect(r.uplink.receivePulse(new THREE.Vector3(40, 0, 0), 24, 0.25)).toBe(false);
  });
});

describe('Phase 3 Combat & Disruption Brain Chips', () => {
  it('Bloodhound highlights wounded enemies, ticks bleed, and heals +12 HP on kills with Arterial Harvest', () => {
    const r = makeRig();
    const wounded = makeEnemy(10, [0, 0, -8], { health: 60, maxHealth: 100 });
    const full = makeEnemy(11, [2, 0, -8], { health: 100, maxHealth: 100 });
    r.alive.push(wounded, full);

    // Fit Bloodhound + Bleeder for Arterial Harvest synergy.
    r.chips.rack.grant('bloodhound'); r.chips.rack.fit('bloodhound', true);
    r.loadout.grant('butcher'); r.loadout.fit('butcher', true);

    expect(r.bloodhound.activate()).toBe(true);
    r.bloodhound.update(0.6);
    expect(r.damages.some(d => d.enemy === wounded && d.source === 'bloodhound')).toBe(true);
    expect(r.damages.some(d => d.enemy === full)).toBe(false);

    r.events.emit('enemy:killed', {
      enemy: wounded, damage: { source: 'bloodhound', type: 'bleed', amount: 10 } as never,
      headshot: false, gibbed: false, sliced: false, distance: 8, playerAirborne: false, playerSpeed: 0,
      severedCount: 0, playerSliding: false, playerWallRunning: false, explosionId: 0,
    });
    expect(r.healed).toBe(12);
  });

  it('Cook Off deterministically detonates up to 12 enemies in 22 m (staggered) and blows fuel tanks', () => {
    const r = makeRig();
    for (let i = 0; i < 16; i++) {
      r.alive.push(makeEnemy(20 + i, [0, 0, -(4 + i)], { id: i === 0 ? 'burner' : 'trooper', tankBlown: false }));
    }
    expect(r.cookOff.activate()).toBe(true);
    // Advance 1 s so all staggered detonations fire.
    for (let k = 0; k < 20; k++) r.cookOff.update(0.06);
    expect(r.explosions.filter(e => e.source === 'cook_off')).toHaveLength(COOK_OFF_CAP);
    // Bigger blast for the fuel carrier, but its own tank rupture is left to damage.ts (the flag is not set by hand).
    expect(r.alive[0]!.tankBlown).toBe(false);
    expect(r.explosions.filter(e => e.radius > 4.9)).toHaveLength(1); // only the burner's blast is enlarged (3.4 x 1.45)
  });

  it('Dread panics/staggers organic enemies within 26 m and ignores machines', () => {
    const r = makeRig();
    const human = makeEnemy(30, [0, 0, -10], { machine: false });
    const bot = makeEnemy(31, [0, 0, -10], { machine: true });
    r.alive.push(human, bot);

    expect(r.dread.activate()).toBe(true);
    expect(human.stagger).toBeGreaterThanOrEqual(3.5);
    expect(bot.stagger).toBeUndefined();
  });

  it('Strafing Run spawns explosions on airborne hits only and caps at 6 blasts per frame', () => {
    const r = makeRig();
    const e = makeEnemy(40, [0, 0, -10]);
    r.alive.push(e);

    expect(r.strafingRun.activate()).toBe(true);

    // Grounded hit -> no blast.
    r.player.grounded = true;
    r.events.emit('enemy:hit', { enemy: e, damage: { source: 'smg', type: 'bullet', amount: 20 } as never, result: {} as never });
    expect(r.explosions).toHaveLength(0);

    // Airborne hits -> spawns blasts, capped strictly at 6 per frame!
    r.player.grounded = false;
    for (let i = 0; i < 10; i++) {
      r.events.emit('enemy:hit', { enemy: e, damage: { source: 'smg', type: 'bullet', amount: 20 } as never, result: {} as never });
    }
    expect(r.explosions.filter(x => x.source === 'strafing_run')).toHaveLength(STRAFING_MAX_PER_FRAME);

    // Next frame resets per-frame budget.
    r.strafingRun.update(1 / 60);
    r.events.emit('enemy:hit', { enemy: e, damage: { source: 'smg', type: 'bullet', amount: 20 } as never, result: {} as never });
    expect(r.explosions.filter(x => x.source === 'strafing_run')).toHaveLength(STRAFING_MAX_PER_FRAME + 1);
    expect(r.explosions.at(-1)).toMatchObject({ radius: 2.8, damage: 55 });
  });

  it('Strafing Run blasts only on the player\'s own gun bullet/pellet hits, and ends on drop', () => {
    const r = makeRig();
    const e = makeEnemy(41, [0, 0, -10]);
    r.alive.push(e);
    r.strafingRun.activate();
    r.player.grounded = false;
    const hit = (type: string, source: string) =>
      r.events.emit('enemy:hit', { enemy: e, damage: { source, type, amount: 20 } as never, result: {} as never });
    hit('slash', 'bloodhound');
    hit('melee', 'kick');
    hit('explosive', 'rocket');
    hit('bullet', 'ally_rifle');
    hit('bullet', 'volatile_decoy');
    expect(r.explosions).toHaveLength(0);
    hit('pellet', 'shotgun');
    expect(r.explosions).toHaveLength(1);

    r.strafingRun.reset();
    r.strafingRun.activate();
    r.events.emit('player:died', { source: 'x' } as never);
    expect(r.strafingRun.active).toBe(false);
  });

  it('Bloodhound, Dread, Cook Off and Uplink stop on death', () => {
    const r = makeRig();
    r.alive.push(makeEnemy(50, [0, 0, -5], { health: 50 }), makeEnemy(51, [0, 0, -6]));
    r.bloodhound.activate();
    r.bloodhound.update(0.3);
    const scene = r.ctx.render.scene;
    expect(scene.children.length).toBeGreaterThan(0);
    r.dread.activate();
    r.cookOff.activate();
    r.uplink.activate();
    r.events.emit('player:died', { source: 'x' } as never);
    expect(r.bloodhound.active).toBe(false);
    expect(scene.children.length).toBe(0);
    expect(r.dread.remaining).toBe(0);
    expect(r.uplink.activeLeft).toBe(0);
    const before = r.explosions.length;
    r.cookOff.update(1);
    expect(r.explosions.length).toBe(before); // queued detonations cancelled
  });
});

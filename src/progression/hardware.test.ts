import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../core/events';
import { AdsZoom, ADS_ZOOM } from '../weapons/adsZoom';
import { Stims } from './stims';
import { GLARE_SHUTTERS, HardwareRuntime } from './hardware';
import type { ImplantId } from './implants';
import type { Ctx, GameEvents } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { MOVE } from '../player/tuning';

function makeEnemy(uid: number, pos: THREE.Vector3, extra: Record<string, unknown> = {}) {
  const damaged: unknown[] = [];
  const knocked: unknown[] = [];
  const enemy = {
    uid,
    id: 'trooper',
    alive: true,
    health: 100,
    maxHealth: 100,
    position: pos.clone(),
    center: pos.clone().add(new THREE.Vector3(0, 1, 0)),
    velocity: new THREE.Vector3(),
    downed: false,
    stagger: 0,
    yaw: 0,
    mode: 'flow',
    face: 'move',
    moveTarget: new THREE.Vector3(),
    char: { anim: { play: vi.fn() } },
    takeDamage: vi.fn((d: { amount: number }) => {
      damaged.push(d);
      enemy.health -= d.amount;
      if (enemy.health <= 0) enemy.alive = false;
    }),
    knockdown: vi.fn((dir: THREE.Vector3, force?: number) => {
      knocked.push({ dir: dir.clone(), force });
      enemy.downed = true;
    }),
    ...extra,
  } as unknown as EnemyInstance & {
    damaged: unknown[];
    knocked: unknown[];
    velocity: THREE.Vector3;
    downed: boolean;
    takeDamage: ReturnType<typeof vi.fn>;
    knockdown: ReturnType<typeof vi.fn>;
  };
  enemy.damaged = damaged;
  enemy.knocked = knocked;
  return enemy;
}

function makeHarness(enemies: EnemyInstance[] = []) {
  const events = new EventBus<GameEvents>();
  const explosions: { pos: THREE.Vector3; spec: Record<string, unknown> }[] = [];
  const pressedSet = new Set<string>();
  const adsZoom = new AdsZoom();

  const player = {
    alive: true,
    parked: false,
    grounded: true,
    crouched: false,
    dashing: false,
    sliding: false,
    speed: 0,
    health: 100,
    maxHealth: MOVE.maxHealth,
    armor: 0,
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.65, 0),
    forward: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(),
    modifiers: { speed: 1, jump: 1, damageTaken: 1, invulnerable: false, infiniteDash: false },
    jumpJet: false,
    jetFuel: MOVE.jetFuel,
    jetFuelMax: MOVE.jetFuel,
    armorCap: MOVE.maxArmor,
    armorAbsorb: MOVE.armorAbsorb,
    armorWear: 1,
    overhealCap: MOVE.overhealMax,
    knockbackScale: 1,
    dashDisabled: false,
    longDash: false,
    wallRunHoldScale: 1,
    wallRunMaxScale: 1,
    wallRunSpeedScale: 1,
    airControlScale: 1,
    noFallStagger: false,
    dashRechargeScale: 1,
    stealthScale: 1,
    selfBlastDamageScale: 1,
    selfBlastPushScale: 1,
    reviveSpeedScale: 1,
    secondHeartHook: null as (() => boolean) | null,
    heal: vi.fn((n: number) => {
      player.health = Math.min(player.maxHealth, player.health + n);
    }),
    addArmor: vi.fn((n: number) => {
      player.armor = Math.min(player.armorCap, player.armor + n);
    }),
  };

  const ctx = {
    events,
    player,
    time: { dt: 0.05, realDt: 0.05, playerDt: 0.05, realElapsed: 10, elapsed: 10, paused: false },
    waves: { phase: 'combat' },
    enemies: {
      alive: enemies,
      // The real knockdown is the enemy system's (enemies/knockFlat.test.ts); here it is counted and the man is thrown.
      knockdown: vi.fn((enemy: EnemyInstance, dir: THREE.Vector3, speed: number) => {
        (enemy as unknown as { knockdown(d: THREE.Vector3, f: number): void }).knockdown(dir, speed);
        (enemy as unknown as { velocity: THREE.Vector3 }).velocity.addScaledVector(dir, speed);
        return true;
      }),
      applyDamage: vi.fn((enemy: EnemyInstance, d: { amount: number }) => {
        (enemy as unknown as { takeDamage(info: unknown): void }).takeDamage(d);
        return { damage: d.amount, killed: !enemy.alive, headshot: false, armorHit: false, region: 'chest' };
      }),
    },
    weapons: { adsZoom, occupy: vi.fn() },
    input: { pressed: (a: string) => pressedSet.has(a) },
    combat: {
      explode: vi.fn((pos: THREE.Vector3, spec: Record<string, unknown>) => {
        explosions.push({ pos: pos.clone(), spec });
      }),
    },
    physics: { raycastInto: vi.fn(() => false), raycast: vi.fn(() => null) },
    fx: { ring: vi.fn(), bloodSpray: vi.fn(), tracer: vi.fn() },
    audio: { play: vi.fn() },
    hud: { banner: vi.fn(), feed: vi.fn(), follow: vi.fn(() => vi.fn()) },
    camera: { addTrauma: vi.fn() },
    render: { post: { flash: vi.fn() }, scene: null },
    contracts: {},
  } as unknown as Ctx;

  const stims = new Stims(ctx);
  const hw = new HardwareRuntime(ctx, stims);
  hw.init();

  return { ctx, events, player, enemySystem: ctx.enemies, adsZoom, stims, hw, explosions, pressedSet };
}

describe('HardwareRuntime', () => {
  it('Glare Shutters scale a flashbang on the player, and come off clean', () => {
    const { player, hw } = makeHarness();
    const eyes = player as unknown as { flashStrengthScale?: number; flashSecondsScale?: number };
    hw.sync(new Set<ImplantId>(['glareShutters']));
    expect(eyes.flashStrengthScale).toBe(GLARE_SHUTTERS.strength);
    expect(eyes.flashSecondsScale).toBe(GLARE_SHUTTERS.seconds);
    expect(GLARE_SHUTTERS.strength).toBeLessThanOrEqual(0.5);
    hw.sync(new Set<ImplantId>());
    expect(eyes.flashStrengthScale).toBe(1);
    expect(eyes.flashSecondsScale).toBe(1);
  });

  it('1. Jump Jet + 5. Mag Boots + 6. Surge Thruster + 10. Steady Hand + 15. Field Medic sync cleanly', () => {
    const { player, adsZoom, stims, hw } = makeHarness();
    hw.sync(new Set<ImplantId>(['jumpJet', 'magBoots', 'longDash', 'steadyHand', 'fieldMedic']));

    expect(player.jumpJet).toBe(true);
    expect(player.wallRunHoldScale).toBe(2.5);
    expect(player.wallRunMaxScale).toBe(2.5);
    expect(player.wallRunSpeedScale).toBe(1.2);
    expect(player.longDash).toBe(true);
    expect(player.reviveSpeedScale).toBe(3);
    expect(stims.speedScale).toBe(2);
    expect(stims.bonusArmor).toBe(20);

    // Steady Hand doubles AdsZoom breath hold from 3.5 s to 7.0 s and cuts cooldown 25%
    expect(adsZoom.holdScale).toBe(2.0);
    expect(adsZoom.cooldownScale).toBe(0.75);
    adsZoom.update(0.1, true, true);
    expect(adsZoom.on).toBe(true);
    adsZoom.update(4.0, true, true);
    expect(adsZoom.on).toBe(true); // would have expired at 3.5 s without Steady Hand
    adsZoom.update(3.0, true, true);
    expect(adsZoom.on).toBe(false);
    expect(adsZoom.cool).toBeCloseTo(ADS_ZOOM.cooldown * 0.75, 2);
  });

  it('2. Blast Boots triggers fall/slam shockwave, 0 self-damage, and dash knockdown', () => {
    const e = makeEnemy(1, new THREE.Vector3(0, 0, -1.2));
    const { events, player, hw, explosions } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['blastBoots']));

    expect(player.selfBlastDamageScale).toBe(0);

    events.emit('player:landed', { impact: 14 });
    expect(explosions.length).toBe(1);
    expect(explosions[0]!.spec.source).toBe('blastBoots');
    expect(explosions[0]!.spec.selfDamage).toBe(0);

    events.emit('player:slam', { impact: 8, position: new THREE.Vector3(), radius: 5, big: false });
    expect(explosions.length).toBe(2);

    // One blast per landing: a slam's own `player:landed` follows it in the same step and adds nothing.
    events.emit('player:slam', { impact: 14, position: new THREE.Vector3(), radius: 5, big: false });
    events.emit('player:landed', { impact: 14 });
    expect(explosions.length).toBe(3);
    // The next plain fall (a later frame) still blasts.
    hw.update(0.05, 0.05);
    events.emit('player:landed', { impact: 14 });
    expect(explosions.length).toBe(4);

    player.dashing = true;
    hw.update(0.05, 0.05);
    expect(e.knockdown).toHaveBeenCalledTimes(1);
  });

  it('3. Dermal Plating raises armour cap to 250, absorb to 78%, and wear to 0.8', () => {
    const { player, hw } = makeHarness();
    hw.sync(new Set<ImplantId>(['dermalPlating']));
    expect(player.armorCap).toBe(250);
    expect(player.armorAbsorb).toBe(0.78);
    expect(player.armorWear).toBe(0.8);
  });

  it('4. Second Heart prevents death once per wave, heals +60 HP, knocks back enemies, resets on wave:clear', () => {
    const e = makeEnemy(2, new THREE.Vector3(0, 0, -5));
    const { events, player, hw } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['secondHeart']));

    player.health = 0;
    expect(player.secondHeartHook!()).toBe(true);
    expect(player.health).toBe(61); // 1 HP + 60 HP defibrillation surge
    expect(hw.modifiers.invulnerable).toBe(true);
    expect(e.knockdown).toHaveBeenCalledTimes(1);

    // Second lethal hit in the same wave is not saved
    expect(player.secondHeartHook!()).toBe(false);

    // Resets on wave:clear
    events.emit('wave:clear', { wave: 1, bonus: 100 });
    expect(hw.secondHeartReady).toBe(true);
  });

  it('7. Recoil Thrusters applies airborne backwards impulse on firing', () => {
    const { events, player, hw } = makeHarness();
    hw.sync(new Set<ImplantId>(['recoilThrusters']));
    player.grounded = false;
    events.emit('weapon:fired', { weapon: 'shotgun', origin: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), suppressed: false });
    // Aiming straight down pushes velocity upward (+Y)
    expect(player.velocity.y).toBeGreaterThan(2.5);
    expect(player.velocity.y).toBeLessThanOrEqual(11.5);
  });

  it('8. Hydraulic Arm boosts melee fling and grabs/hurls severed limbs for 140 blunt dmg', () => {
    const e1 = makeEnemy(10, new THREE.Vector3(1.4, 0, 0));
    const e2 = makeEnemy(11, new THREE.Vector3(0, 0.5, -5.0));
    const { events, hw } = makeHarness([e1, e2]);
    hw.sync(new Set<ImplantId>(['hydraulicArm']));

    // Melee hit adds +18 m/s fling velocity
    events.emit('enemy:hit', {
      enemy: e1,
      damage: { amount: 40, type: 'melee', point: e1.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 100, source: 'kick' },
      result: { dealt: 40, killed: false, headshot: false, severed: [], blocked: false },
    });
    expect(e1.velocity.length()).toBeGreaterThan(15);

    // Sever limb near player, then grab & hurl it into e2
    events.emit('enemy:severed', {
      enemy: e1,
      region: 'armL',
      damage: { amount: 40, type: 'slash', point: e1.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 50, source: 'sword' },
    });
    expect(hw.tryHurlNearbyLimb()).toBe(true);
    for (let i = 0; i < 10; i++) hw.update(0.02, 0.02);
    expect(e2.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ amount: 140, source: 'hydraulic_limb' }));
  });

  it('8b. Hydraulic Arm flings only on the player\'s own melee, not bleed, hardware knockdowns, allies or teammates', () => {
    const e = makeEnemy(12, new THREE.Vector3(1.4, 0, 0));
    const { events, hw, ctx } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['hydraulicArm']));
    const hit = (type: string, source: string) => events.emit('enemy:hit', {
      enemy: e,
      damage: { amount: 10, type: type as never, point: e.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 10, source },
      result: { dealt: 10, killed: false, headshot: false, severed: [], blocked: false },
    });
    hit('slash', 'bloodhound');
    hit('melee', 'slideSpikes');
    hit('melee', 'blastBoots');
    hit('melee', 'hydraulic_limb');
    hit('melee', 'ally_bailiff');
    expect(e.velocity.length()).toBe(0);

    (ctx as unknown as { coop: unknown }).coop = { world: { notMine: () => true } };
    hit('slash', 'sword');
    expect(e.velocity.length()).toBe(0);

    (ctx as unknown as { coop: unknown }).coop = { world: { notMine: () => false } };
    hit('slash', 'sword');
    expect(e.velocity.length()).toBeGreaterThan(15);
  });

  it('8c. Hydraulic Arm: a melee hit knocks a living man down at +18 m/s along the strike, and sends a corpse flying', () => {
    const e = makeEnemy(13, new THREE.Vector3(1.4, 0, 0));
    const { events, hw, ctx } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['hydraulicArm']));
    const dir = new THREE.Vector3(0, 0, -1);
    const hit = () => events.emit('enemy:hit', {
      enemy: e,
      damage: { amount: 10, type: 'slash', point: e.center.clone(), dir: dir.clone(), force: 10, source: 'sword' },
      result: { dealt: 10, killed: false, headshot: false, severed: [], blocked: false },
    });
    hit();
    const knock = (ctx.enemies as unknown as { knockdown: ReturnType<typeof vi.fn> }).knockdown;
    expect(knock).toHaveBeenCalledTimes(1);
    const [who, push, speed] = knock.mock.calls[0]!;
    expect(who).toBe(e);
    expect(speed).toBe(18);
    expect(push.z).toBeLessThan(-0.9);
    expect(e.downed).toBe(true);

    // A corpse has no knockdown: gore gets an impulse of 18 m/s on the body (a man is 85 kg).
    e.alive = false;
    const corpse = { handle: {}, point: new THREE.Vector3(), distance: 1, normal: new THREE.Vector3(), bone: 3, region: 'chest' };
    const damageCorpse = vi.fn();
    (ctx as unknown as { gore: unknown }).gore = { raycastCorpses: vi.fn(() => corpse), damageCorpse };
    hit();
    expect(knock).toHaveBeenCalledTimes(1);
    expect(damageCorpse).toHaveBeenCalledTimes(1);
    expect(damageCorpse.mock.calls[0]![1]).toMatchObject({ force: 18 * 85, source: 'hydraulic_fling' });
    expect(damageCorpse.mock.calls[0]![1].dir.z).toBeLessThan(-0.9);
  });

  it('14c. Voice Box recruits walk after the player, stop within 5 m, and fire only on a man they can see, never the player', async () => {
    const { enlist } = await import('../enemies/outpost/soldier');
    const man = makeEnemy(50, new THREE.Vector3(0, 0, -12));
    enlist(man as never, { surrendered: true, fate: 'surrender', morale: 10 } as never);
    const foe = makeEnemy(51, new THREE.Vector3(10, 0, -12));
    const { hw, ctx, player } = makeHarness([man, foe]);
    hw.sync(new Set<ImplantId>(['voiceBox']));
    (ctx as unknown as { player: typeof player }).player.position.set(0, 0, 0);
    expect(hw.tryCommandeerSurrendered()).toBe(man);
    // The wall between them: nothing to shoot, so he walks the flow field to the player.
    const raycast = (ctx.physics as unknown as { raycast: ReturnType<typeof vi.fn> }).raycast;
    raycast.mockReturnValue({ distance: 3 });
    hw.update(0.1, 0.1);
    const m = man as unknown as { mode: string; face: string };
    expect(m.mode).toBe('flow');
    expect(m.face).toBe('move');
    expect(foe.takeDamage).not.toHaveBeenCalled();
    // Close to the player he plants, and with the foe in the clear he turns and fires.
    man.position.set(0, 0, -4);
    man.center.set(0, 1, -4);
    raycast.mockReturnValue(null);
    (ctx.time as { elapsed: number }).elapsed = 11;
    for (let i = 0; i < 10; i++) hw.update(0.1, 0.1);
    expect(m.mode).toBe('point');
    expect(m.face).toBe('lock');
    expect(foe.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ source: 'ally_recruit' }));
    expect(player.health).toBe(100);
    // Flags come back at the end.
    hw.update(18, 18);
    expect(m.mode).toBe('flow');
    expect(m.face).toBe('move');
  });

  it('9. Blast Lining cuts self-damage 65% and multiplies self blast push 1.6x', () => {
    const { player, hw } = makeHarness();
    hw.sync(new Set<ImplantId>(['blastLining']));
    expect(player.selfBlastDamageScale).toBeCloseTo(0.35);
    expect(player.selfBlastPushScale).toBeCloseTo(1.6);
  });

  it('11. Kinetic Plating charges at 1.25 per dmg and discharges 180 dmg / 9 m wave at 100', () => {
    const e = makeEnemy(3, new THREE.Vector3(0, 0, -6));
    const { events, hw, explosions } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['kineticPlating']));

    events.emit('player:damaged', { amount: 40, type: 'bullet' });
    expect(hw.kineticCharge).toBe(50);
    expect(explosions.length).toBe(0);

    events.emit('player:damaged', { amount: 40, type: 'bullet' });
    expect(hw.kineticCharge).toBe(0);
    expect(explosions.length).toBe(1);
    expect(explosions[0]!.spec.damage).toBe(180);
    expect(explosions[0]!.spec.radius).toBe(9);
    events.emit('player:damaged', { amount: 95, type: 'bullet' });
    expect(hw.kineticCharge).toBeCloseTo(18.75);
    hw.sync(new Set());
    expect(hw.kineticCharge).toBe(0);
    expect(e.knockdown).toHaveBeenCalledTimes(2);
  });

  it('12. Cloak Weave drops stealthScale to 0.15 after 0.8 s still and breaks on firing', () => {
    const { events, player, hw } = makeHarness();
    hw.sync(new Set<ImplantId>(['cloakWeave']));
    player.speed = 0;

    hw.update(0.5, 0.5);
    expect(player.stealthScale).toBe(1);
    hw.update(0.4, 0.4);
    expect(hw.cloakActive).toBe(true);
    expect(player.stealthScale).toBe(0.15);

    // Firing breaks cloak for 1.5 s
    events.emit('weapon:fired', { weapon: 'smg', origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), suppressed: false });
    hw.update(0.1, 0.1);
    expect(hw.cloakActive).toBe(false);
    expect(player.stealthScale).toBe(1);
  });

  it('12b. Phase gives full stealth (stealthScale 0) with or without Cloak Weave, and releases it after', () => {
    const { ctx, player, hw } = makeHarness();
    const phase = { active: false };
    (ctx as unknown as { contracts: unknown }).contracts = { phase };
    player.speed = 5; // moving: Cloak Weave alone would not engage

    hw.sync(new Set<ImplantId>());
    phase.active = true;
    hw.update(0.05, 0.05);
    expect(player.stealthScale).toBe(0);
    phase.active = false;
    hw.update(0.05, 0.05);
    expect(player.stealthScale).toBe(1);

    hw.sync(new Set<ImplantId>(['cloakWeave']));
    phase.active = true;
    hw.update(0.05, 0.05);
    expect(player.stealthScale).toBe(0);
    expect(hw.cloakActive).toBe(false);
    phase.active = false;
    player.speed = 0;
    hw.update(1, 1);
    expect(player.stealthScale).toBe(0.15);
  });

  it('13. Slide Spikes damages and knocks down enemies slid into within 1.35 m', () => {
    const e = makeEnemy(4, new THREE.Vector3(0, 0, -1.0), { health: 200, maxHealth: 200 });
    const { player, hw } = makeHarness([e]);
    hw.sync(new Set<ImplantId>(['slideSpikes']));
    player.sliding = true;
    player.speed = 22;

    hw.update(0.05, 0.05);
    expect(e.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ amount: 115, source: 'slideSpikes' }));
    expect(e.knockdown).toHaveBeenCalledTimes(1);
  });

  it('14. Voice Box commandeers surrendered soldiers who fire on hostile enemies', async () => {
    const { enlist } = await import('../enemies/outpost/soldier');
    const soldierData = { surrendered: true, fate: 'surrender', morale: 10 };
    const surrendered = makeEnemy(20, new THREE.Vector3(0, 0, -5));
    enlist(surrendered as never, soldierData as never);
    const hostile = makeEnemy(21, new THREE.Vector3(0, 0, -12));
    const { hw } = makeHarness([surrendered, hostile]);
    hw.sync(new Set<ImplantId>(['voiceBox']));

    const recruit = hw.tryCommandeerSurrendered();
    expect(recruit).toBe(surrendered);
    expect(soldierData.surrendered).toBe(false);
    expect(hw.recruits.length).toBe(1);

    // Step 0.5 s so recruit opens fire on hostile enemy with ally_recruit source
    hw.update(0.5, 0.5);
    expect(hostile.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ source: 'ally_recruit', amount: 24 }));
    // Enlisted, his own AI is off and nothing hostile targets him; at the end his flags come back as they were.
    expect((surrendered as { scriptedNpc?: boolean }).scriptedNpc).toBe(true);
    expect((surrendered as { nonHostile?: boolean }).nonHostile).toBe(true);
    hw.update(18, 18);
    expect(hw.recruits.length).toBe(0);
    expect((surrendered as { scriptedNpc?: boolean }).scriptedNpc).toBe(false);
    expect((surrendered as { nonHostile?: boolean }).nonHostile).toBe(false);
  });

  it('14b. Voice Box never acts on the E key itself (the prisoner\'s), only on the prisoner the player questions', async () => {
    const { enlist } = await import('../enemies/outpost/soldier');
    const near = makeEnemy(40, new THREE.Vector3(0, 0, -3));
    const asked = makeEnemy(41, new THREE.Vector3(0, 0, -8));
    const nearData = { surrendered: true, fate: 'surrender', morale: 10 };
    const askedData = { surrendered: true, fate: 'surrender', morale: 10 };
    enlist(near as never, nearData as never);
    enlist(asked as never, askedData as never);
    const { hw, events, ctx } = makeHarness([near, asked]);
    hw.sync(new Set<ImplantId>(['voiceBox']));
    (ctx as unknown as { input: unknown }).input = { pressed: (k: string) => k === 'interact', isDown: () => true, released: () => false };
    hw.update(0.05, 0.05);
    expect(hw.recruits.length).toBe(0);
    expect(nearData.surrendered).toBe(true);
    events.emit('prisoner:questioned', { enemy: asked, truthful: true, marks: [], seconds: 6 } as never);
    expect(hw.recruits.map(r => r.enemy)).toEqual([asked]);
    expect(nearData.surrendered).toBe(true);
  });

  it('16-18. Off-Label Glass Jaw, Bleeder, and Heavy Frame enforce exact benefits and real costs', () => {
    const { events, player, hw, ctx } = makeHarness();

    // Glass Jaw: 2x dmg, 50 max HP, overheal cap 100
    hw.sync(new Set<ImplantId>(['glassJaw']));
    expect(hw.modifiers.damage).toBe(2.0);
    expect(player.maxHealth).toBe(50);
    expect(player.health).toBe(50);
    expect(player.overhealCap).toBe(100);
    player.health = 76;
    hw.sync(new Set<ImplantId>(['glassJaw', 'magBoots']));
    expect(player.health).toBe(76);

    // Bleeder: -4 HP/s drain to 1 HP, +15% speed, +22 HP on kill
    player.health = 100;
    hw.sync(new Set<ImplantId>(['bleeder']));
    expect(hw.modifiers.speed).toBeCloseTo(1.15);
    hw.update(1.0, 1.0);
    expect(player.health).toBe(96);
    events.emit('enemy:killed', {
      enemy: makeEnemy(30, new THREE.Vector3()),
      damage: { amount: 50, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 10, source: 'smg' },
      headshot: false,
      gibbed: false,
      sliced: false,
      severedCount: 0,
      distance: 10,
      playerAirborne: false,
      playerSliding: false,
      playerWallRunning: false,
      playerSpeed: 0,
      explosionId: null,
    });
    expect(player.heal).toHaveBeenCalledWith(22);

    // Allies', recruits' and teammates' kills do not heal.
    const kill = (source: string) => events.emit('enemy:killed', {
      enemy: makeEnemy(31, new THREE.Vector3()),
      damage: { amount: 50, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), force: 10, source },
      headshot: false, gibbed: false, sliced: false, severedCount: 0, distance: 10,
      playerAirborne: false, playerSliding: false, playerWallRunning: false, playerSpeed: 0, explosionId: null,
    });
    player.heal.mockClear();
    kill('ally_rifle');
    kill('ally_recruit');
    expect(player.heal).not.toHaveBeenCalled();
    (ctx as unknown as { coop: unknown }).coop = { world: { notMine: () => true } };
    kill('smg');
    expect(player.heal).not.toHaveBeenCalled();
    (ctx as unknown as { coop: unknown }).coop = undefined;
    kill('smg');
    expect(player.heal).toHaveBeenCalledWith(22);

    // Heavy Frame: 0.6x damageTaken, 85% less knockback, dashDisabled, -12% speed
    hw.sync(new Set<ImplantId>(['heavyFrame']));
    expect(hw.modifiers.damageTaken).toBeCloseTo(0.6);
    expect(hw.modifiers.speed).toBeCloseTo(0.88);
    expect(player.dashDisabled).toBe(true);
    expect(player.knockbackScale).toBeCloseTo(0.15);
  });
});

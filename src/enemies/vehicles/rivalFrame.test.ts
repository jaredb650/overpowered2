/** Unit & behavioral tests for the Harbourmaster's NPC-controlled Ironclad RivalFrame mech boss. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { MissileTarget, ProjectileSpec, VehicleRadarTarget } from '../../core/gameplay';
import { ArmorDamage } from '../../frame/armorDamage';
import { Physics } from '../../physics/Physics';
import { PANS } from '../../world/map/holdfast/plan';
import { RIVAL_FRAME, RivalFrame } from './rivalFrame';

function makeMockCtx() {
  let nextHandle = 1;
  const colliders = new Map<number, { handle: number; pos: THREE.Vector3; rot: THREE.Quaternion; removed: boolean }>();
  const signals: string[] = [];
  const feeds: string[] = [];
  const floatTexts: string[] = [];
  const projectiles: ProjectileSpec[] = [];
  const sounds: string[] = [];
  const beams: number[] = [];
  const playerDamage: { amount: number; source: string; type: string }[] = [];
  const scene = new THREE.Scene();

  const warnings = { zone: vi.fn(), lane: vi.fn(() => 2), releaseLane: vi.fn() };
  const ctx = {
    enemies: { aiWorld: { telegraphs: warnings } },
    world: { objects: { damageExplosivesInRadius: vi.fn() } },
    time: { elapsed: 0, dt: 0.016 },
    render: {
      scene,
      materials: { patch: <T>(m: T) => m },
      lights: { flash: vi.fn() },
    },
    physics: {
      addStaticBox: (pos: THREE.Vector3) => {
        const handle = nextHandle++;
        const rec = { handle, pos: pos.clone(), rot: new THREE.Quaternion(), removed: false };
        colliders.set(handle, rec);
        return {
          handle,
          setTranslation: (v: THREE.Vector3) => rec.pos.copy(v),
          setRotation: (q: THREE.Quaternion) => rec.rot.copy(q),
        };
      },
      world: {
        removeCollider: (c: { handle: number }) => {
          const rec = colliders.get(c.handle);
          if (rec) rec.removed = true;
        },
      },
    },
    player: {
      position: new THREE.Vector3(-86, 0, 35),
      eye: new THREE.Vector3(-86, 4.2, 35),
      velocity: new THREE.Vector3(2, 0, 0),
      alive: true,
      takeDamage: (d: { amount: number; source: string; type: string }) => playerDamage.push(d),
      push: vi.fn(),
    },
    audio: {
      play: (id: string) => sounds.push(id),
      startLoop: vi.fn(() => ({ alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
    },
    fx: {
      explosion: vi.fn(),
      chips: vi.fn(),
      embers: vi.fn(),
      smoke: vi.fn(),
      dust: vi.fn(),
      slam: vi.fn(),
      ring: vi.fn(),
      beam: () => beams.push(1),
      muzzleFlash: vi.fn(),
      tracer: vi.fn(),
    },
    hud: {
      hitMarker: vi.fn(),
      feed: (text: string) => feeds.push(text),
      floatText: (_at: THREE.Vector3, text: string) => floatTexts.push(text),
      follow: () => () => {},
    },
    camera: { addTrauma: vi.fn() },
    campaign: { signal: (s: string) => signals.push(s) },
    progression: { award: vi.fn() },
    combat: {
      spawnProjectile: (spec: ProjectileSpec) => projectiles.push({ ...spec, origin: spec.origin.clone(), velocity: spec.velocity.clone() }),
    },
  } as unknown as Ctx;

  return { ctx, warnings, colliders, signals, feeds, floatTexts, projectiles, sounds, beams, playerDamage, scene };
}

describe('RivalFrame (Harbourmaster Ironclad Mech Boss)', () => {
  it('spawns cleanly with full HP, HUD state, missile paintability, and hide/reset support', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);

    expect(rival.alive).toBe(false);
    expect(rival.active).toBe(false);
    expect(rival.barFraction()).toBe(0);
    expect(rival.barLabel()).toBe('HARBOURMASTER // IRONCLAD FRAME');

    rival.spawn(new THREE.Vector3(-86, 0, -5), 0);
    expect(rival.alive).toBe(true);
    expect(rival.active).toBe(true);
    expect(rival.health).toBe(RIVAL_FRAME.maxHealth);
    expect(rival.barFraction()).toBe(1);
    expect(rival.root.visible).toBe(true);

    const paintables: MissileTarget[] = [];
    rival.paintable(paintables);
    expect(paintables.length).toBe(1);
    expect(paintables[0]!.alive).toBe(true);

    const highlighted: THREE.Object3D[] = [];
    rival.highlightMeshes(highlighted);
    expect(highlighted.length).toBeGreaterThan(0);

    rival.hide();
    expect(rival.alive).toBe(false);
    expect(rival.active).toBe(false);
    expect(rival.root.visible).toBe(false);

    rival.dispose();
  });

  it('strafes inside PANS bounds, tracks player, and executes rotary, heavy cannon, missile salvo, and jump-jet leap attacks', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5), Math.PI);
    const startPos = rival.position.clone();

    // Simulate 22 seconds of active Mech-vs-Mech combat
    let sawAirborne = false;
    for (let i = 0; i < 440; i++) {
      m.ctx.time.elapsed += 0.05;
      rival.update(0.05);
      if (rival.position.y > 2.5) sawAirborne = true;
      expect(rival.position.x).toBeGreaterThanOrEqual(PANS.x0);
      expect(rival.position.x).toBeLessThanOrEqual(PANS.x1);
      expect(rival.position.z).toBeGreaterThanOrEqual(PANS.z0);
      expect(rival.position.z).toBeLessThanOrEqual(PANS.z1);
    }

    // Mech actively moved/circled and aimed toward the player
    expect(rival.position.distanceTo(startPos)).toBeGreaterThan(5);

    // Fired left-arm rotary bursts, right-arm heavy cannon (with laser telegraph), and 4-missile shoulder salvo
    expect(m.projectiles.some(p => p.source === 'rival_rotary')).toBe(true);
    expect(m.projectiles.some(p => p.source === 'rival_cannon')).toBe(true);
    expect(m.beams.length).toBeGreaterThan(0);
    const missiles = m.projectiles.filter(p => p.source === 'rival_missile');
    expect(missiles.length).toBeGreaterThanOrEqual(RIVAL_FRAME.missileCount);

    // Performed jump-jet reposition leap
    expect(sawAirborne).toBe(true);
    expect(m.feeds.some(f => f.includes('JUMP-JET LEAP'))).toBe(true);

    rival.dispose();
  });

  it('pierces a surviving hull, decelerates horizontally at either tick rate and clears the wound on restart', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    const start = new THREE.Vector3(-86, 0, -5);
    const dir = new THREE.Vector3(0, 0.15, 1);
    for (const dt of [0.05, 1 / 120]) {
      rival.spawn(start);
      expect(rival.root.getObjectByName('stake.entry')).toBeUndefined();
      const contact = start.clone().add(new THREE.Vector3(0, 4, -1.25));
      expect(rival.frameBlow(contact, 0.8, 1840, dir, 'frame_bunker_charged')).toBe(1);
      expect(rival.health).toBeCloseTo(rival.maxHealth - 1840 * 0.85);
      expect(rival.root.getObjectByName('stake.entry')).toBeDefined();
      expect(rival.position.equals(start)).toBe(true);
      let last = Infinity;
      for (let i = 0; i < Math.round(0.55 / dt); i++) {
        const before = rival.position.z;
        rival.update(dt);
        const step = rival.position.z - before;
        expect(step).toBeGreaterThanOrEqual(0);
        expect(step).toBeLessThanOrEqual(last + 1e-6);
        last = step;
      }
      expect(rival.position.z - start.z).toBeCloseTo(6.4);
      expect(rival.position.y).toBe(0);
      expect(rival.root.position.equals(rival.position)).toBe(true);
      expect(m.colliders.get(rival.colliderFor('legs')!.handle)!.pos.z).toBeCloseTo(rival.position.z);
    }
    rival.dispose();
    expect(rival.root.getObjectByName('stake.entry')).toBeUndefined();
  });

  it('lifts both skids on an uppercut and settles the hitboxes back onto the ground', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, 0));
    rival.frameBlow(new THREE.Vector3(-86, 3, 1), 3, 400, new THREE.Vector3(0, 1, -0.48), 'frame_backhand');
    rival.update(0.13);
    expect(rival.root.position.y).toBeGreaterThan(0.6);
    expect(m.colliders.get(rival.colliderFor('legs')!.handle)!.pos.y).toBeGreaterThan(1.95);
    rival.update(0.15);
    expect(rival.root.position.y).toBe(0);
    expect(m.colliders.get(rival.colliderFor('legs')!.handle)!.pos.y).toBeCloseTo(1.35);
    rival.dispose();
  });

  it('sweeps past its own Rapier hitboxes, stops at a wall, and respects the Salt Flats boundary', async () => {
    const physics = await Physics.create();
    const m = makeMockCtx();
    const rival = new RivalFrame({ ...m.ctx, physics }, null);
    try {
      rival.spawn(new THREE.Vector3(-86, 0, 0));
      physics.addStaticBox(new THREE.Vector3(-81.9, 3, 0), new THREE.Vector3(0.1, 3, 5), null, 'metal');
      physics.step(1 / 60);
      const strike = () => rival.frameBlow(rival.position.clone().setY(4), 0.8, 1840,
        new THREE.Vector3(1, 0, 0), 'frame_bunker_charged');
      strike();
      rival.update(0.5);
      expect(rival.position.x).toBeGreaterThan(-83.6);
      expect(rival.position.x).toBeLessThanOrEqual(-83.5);
      rival.spawn(new THREE.Vector3(PANS.x1 - 10.3, 0, 0));
      strike();
      rival.update(0.5);
      expect(rival.position.x).toBeCloseTo(PANS.x1 - 10);
    } finally {
      rival.dispose();
      physics.world.free();
    }
  });

  it('rate limits automatic gun dents but always registers melee and the hammer displaces more than the jab', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    const mark = vi.spyOn(ArmorDamage.prototype, 'hit');
    try {
      const start = new THREE.Vector3(-86, 0, -5);
      const dir = new THREE.Vector3(-1, 0, 0);
      for (const damage of [160, 240]) {
        rival.spawn(start);
        mark.mockClear();
        const torso = rival.colliderFor('torso')!;
        const at = start.clone().setY(4);
        for (let i = 0; i < 3; i++) rival.shot(torso, at, 240, 'frame_40mm');
        expect(mark).toHaveBeenCalledTimes(1);
        rival.frameBlow(at, 3, damage, dir, 'frame_backhand');
        expect(mark).toHaveBeenCalledTimes(2);
        rival.update(0.33);
        expect(start.x - rival.position.x).toBeCloseTo(damage === 240 ? 2.8 : 0.85);
        rival.shot(torso, at, 240, 'frame_40mm');
        expect(mark).toHaveBeenCalledTimes(3);
      }
    } finally {
      mark.mockRestore();
      rival.dispose();
    }
  });

  it('takes ExtraTarget damage from shot (cockpit crit), 105mm Howitzer direct hit (with stagger), blast, and frameBlow', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5), 0);

    const torsoCol = rival.colliderFor('torso')!;
    const cockpitCol = rival.colliderFor('cockpit')!;
    expect(torsoCol).not.toBeNull();
    expect(cockpitCol).not.toBeNull();

    // Cockpit hit deals 1.35x crit damage with heavy weapon
    const hp0 = rival.health;
    expect(rival.shot(cockpitCol, rival.position, 100, 'frame_rotary')).toBe(true);
    expect(rival.health).toBeCloseTo(hp0 - 135);

    // 105mm Howitzer direct hit deals 1.35x boosted damage and staggers the mech!
    const hp1 = rival.health;
    expect(rival.direct(torsoCol, rival.position, 400, 'shell', 'frame_howitzer')).toBe(true);
    expect(rival.health).toBeCloseTo(hp1 - 540);
    expect(rival.staggerLeft).toBeGreaterThan(0);
    expect(m.floatTexts).toContain('STAGGERED');

    // Blast damage from player explosion registers cleanly
    const hp2 = rival.health;
    const hitCount = rival.blast(rival.position.clone().setY(3.8), {
      radius: 10,
      damage: 300,
      kind: 'shell',
      source: 'frame_howitzer',
      team: 'player',
    });
    expect(hitCount).toBe(1);
    expect(rival.health).toBeLessThan(hp2 - 200);

    // Frame melee/stomp blow registers cleanly
    const hp3 = rival.health;
    expect(rival.frameBlow(rival.position.clone().setY(3.5), 6, 200)).toBe(1);
    expect(rival.health).toBeCloseTo(hp3 - 230);

    rival.dispose();
  });

  it('triggers emergency cockpit eject at 0 HP, rockets skyward, lands after ~1.8s, signals harbour:ejected, and invokes onEjected', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    const landedAt: THREE.Vector3[] = [];
    rival.onEjected = pos => landedAt.push(pos);

    rival.spawn(new THREE.Vector3(-86, 0, -5), 0.4);
    const torsoCol = rival.colliderFor('torso')!;

    // Deal lethal 105mm Howitzer damage
    rival.direct(torsoCol, rival.position, RIVAL_FRAME.maxHealth, 'shell', 'frame_howitzer');
    expect(rival.alive).toBe(false);
    expect(rival.active).toBe(true);
    expect(rival.phase).toBe('ejecting');
    expect(rival.health).toBe(0);
    expect(rival.barFraction()).toBe(0);
    expect(m.signals).not.toContain('harbour:ejected');
    expect(landedAt.length).toBe(0);

    // No longer paintable by missiles during eject
    const paintables: MissileTarget[] = [];
    rival.paintable(paintables);
    expect(paintables.length).toBe(0);

    // Step halfway through eject arc (~0.9s): still ejecting
    for (let i = 0; i < 18; i++) {
      m.ctx.time.elapsed += 0.05;
      rival.update(0.05);
    }
    expect(rival.phase).toBe('ejecting');
    // Collider parking must not overwrite the capsule launch origin.
    expect(m.scene.children.some(child => child.visible && child.position.y >= RIVAL_FRAME.ejectPeakHeight)).toBe(true);
    expect(landedAt.length).toBe(0);

    // Finish the 1.8s eject arc -> touchdown!
    for (let i = 0; i < 20; i++) {
      m.ctx.time.elapsed += 0.05;
      rival.update(0.05);
    }
    expect(rival.phase).toBe('wrecked');
    expect(m.signals).toContain('harbour:ejected');
    expect(landedAt.length).toBe(1);
    expect(landedAt[0]!.distanceTo(rival.ejectLandingPoint)).toBeLessThan(0.001);
    expect(rival.ejectLandingPoint.x).toBeGreaterThanOrEqual(PANS.x0);
    expect(rival.ejectLandingPoint.x).toBeLessThanOrEqual(PANS.x1);
    expect(rival.ejectLandingPoint.z).toBeGreaterThanOrEqual(PANS.z0);
    expect(rival.ejectLandingPoint.z).toBeLessThanOrEqual(PANS.z1);
    expect(rival.ejectLandingPoint.distanceTo(rival.position)).toBeGreaterThan(8);

    rival.dispose();
  });

  it('launches out of Old Mother wreck along a ~16m parabolic jump-jet arc and transitions cleanly into active combat on touchdown', () => {
    const m = makeMockCtx();
    const light = RivalFrame.makeJetLight();
    m.scene.add(light);
    const rival = new RivalFrame(m.ctx, null, light);
    expect(light.intensity).toBe(0);
    const origin = new THREE.Vector3(-94, 6.2, -16);
    const landAt = new THREE.Vector3(-70, 0, -4);
    const facingYaw = 0.55;

    rival.launchFromWreck(origin, landAt, facingYaw);
    expect(rival.phase).toBe('launching');
    expect(rival.active).toBe(true);
    expect(rival.alive).toBe(false);
    expect(rival.barFraction()).toBe(1);
    expect(rival.root.visible).toBe(true);
    expect(rival.position.distanceTo(origin)).toBeLessThan(0.01);
    expect(m.sounds).toContain('flame_ignite');
    expect(m.sounds).toContain('steam_burst');
    expect(m.ctx.audio.startLoop).toHaveBeenCalledWith('flame_loop', expect.anything());

    // Step across the ~1.45 s flight arc and verify apex height & terrain non-clipping.
    let maxY = 0;
    let minY = Infinity;
    for (let i = 0; i < 20; i++) {
      m.ctx.time.elapsed += 0.05;
      rival.update(0.05);
      expect(light.parent).toBe(m.scene);
      expect(light.intensity).toBeGreaterThan(0);
      expect(light.position.distanceTo(rival.position)).toBeLessThan(6);
      maxY = Math.max(maxY, rival.position.y);
      minY = Math.min(minY, rival.position.y);
      expect(rival.position.y).toBeGreaterThanOrEqual(0);
    }
    expect(rival.phase).toBe('launching');
    expect(maxY).toBeGreaterThanOrEqual(14);
    expect(maxY).toBeLessThanOrEqual(18.5);
    expect(minY).toBeGreaterThanOrEqual(0);

    // Finish the arc -> verify exact touchdown on landAt and immediate transition to active combat!
    let touchdownPos: THREE.Vector3 | null = null;
    for (let i = 0; i < 15; i++) {
      m.ctx.time.elapsed += 0.05;
      rival.update(0.05);
      if (rival.phase === 'active' && !touchdownPos) {
        touchdownPos = rival.position.clone();
      }
    }
    expect(rival.phase).toBe('active');
    expect(rival.alive).toBe(true);
    expect(light.intensity).toBe(0);
    expect(light.parent).toBe(m.scene);
    expect(touchdownPos).not.toBeNull();
    expect(touchdownPos!.y).toBe(0);
    expect(touchdownPos!.x).toBeCloseTo(landAt.x, 2);
    expect(touchdownPos!.z).toBeCloseTo(landAt.z, 2);
    expect(m.sounds).toContain('titan_stomp');
    expect(m.sounds).toContain('slam_impact');
    expect(m.ctx.fx.ring).toHaveBeenCalled();
    expect(m.ctx.fx.slam).toHaveBeenCalled();

    // Hit zones are immediately live and damageable right after touchdown.
    const torsoCol = rival.colliderFor('torso')!;
    const hpBefore = rival.health;
    expect(rival.direct(torsoCol, rival.position, 400, 'shell', 'frame_howitzer')).toBe(true);
    expect(rival.health).toBeLessThan(hpBefore);

    rival.dispose();
    expect(light.parent).toBeNull();
  });

  it('shears the firing arm, parks its collider and restores both weapons on checkpoint restart', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    const origin = new THREE.Vector3(-86, 0, -5);
    rival.spawn(origin);
    const rotary = rival.colliderFor('rotary')!;
    const cannon = rival.colliderFor('cannon')!;
    const originalCount = m.scene.children.length;
    for (let i = 0; i < 51; i++) rival.update(0.05);
    expect(rival.attack).toBe('rotary');
    rival.shot(rotary, rival.position, RIVAL_FRAME.armHealth, 'frame_rotary');
    expect(rival.rotaryBroken).toBe(true);
    expect(rival.cannonBroken).toBe(false);
    expect(rival.cue()).toContain('VISOR');
    const after = rival.health;
    rival.shot(rotary, rival.position, 10, 'frame_rotary');
    expect(rival.health).toBe(after);
    expect(m.colliders.get(rotary.handle)!.pos.y).toBeLessThan(-100);
    expect(m.scene.children.length).toBe(originalCount + 1);
    for (let i = 0; i < 160; i++) rival.update(0.05);
    expect(m.projectiles.some(p => p.source === 'rival_cannon')).toBe(true);
    expect(m.projectiles.some(p => p.source === 'rival_rotary')).toBe(false);
    rival.shot(cannon, rival.position, RIVAL_FRAME.armHealth, 'frame_rotary');
    expect(rival.cannonBroken).toBe(true);
    rival.hide();
    expect(m.scene.children.length).toBe(originalCount);
    rival.spawn(origin);
    expect(rival.rotaryBroken || rival.cannonBroken).toBe(false);
    expect(m.colliders.get(rotary.handle)!.pos.y).toBeGreaterThan(0);
    rival.dispose();
    expect(m.scene.children).toHaveLength(0);
  });

  it('makes the exposed visor a timed reward, rejects duplicate howitzer shockwave and prevents stagger lock', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5));
    const visor = rival.colliderFor('cockpit')!;
    const at = rival.position.clone().setY(4.2);
    rival.blast(at, { kind: 'finisher', team: 'player', source: 'frame_howitzer', damage: 680, radius: 15 });
    expect(rival.frameBlow(at, 22, 280, null, 'frame_howitzer')).toBe(0);
    expect(rival.staggerLeft).toBeGreaterThan(0);
    const hp = rival.health;
    rival.shot(visor, at, 68, 'frame_rotary');
    const crit = hp - rival.health;
    for (let i = 0; i < 14; i++) rival.update(0.05);
    const after = rival.health;
    rival.shot(visor, at, 68, 'frame_rotary');
    expect(crit).toBeGreaterThan((after - rival.health) * 1.5);
    rival.direct(visor, at, 300, 'shell', 'frame_howitzer');
    expect(rival.staggerLeft).toBe(0);
    rival.dispose();
  });

  it.each([false, true])('marks a fixed impact, with a real airborne dodge (jets %s)', jets => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5));
    rival.health = rival.maxHealth * 0.55;
    rival.update(0.05);
    expect(rival.attack).toBe('jump');
    expect(rival.cue()).toContain('II / STOMP');
    const [point, radius, lead] = m.warnings.zone.mock.calls[0]!;
    expect(radius).toBe(RIVAL_FRAME.stompRadius);
    expect(lead).toBeCloseTo(RIVAL_FRAME.jumpWindup + RIVAL_FRAME.jumpDuration);
    expect(point.distanceTo(m.ctx.player.position)).toBeLessThan(radius);
    if (jets) m.ctx.player.position.y = 6;
    for (let i = 0; i < 20; i++) rival.update(0.05);
    expect(m.playerDamage.length).toBe(0);
    const targets: VehicleRadarTarget[] = [];
    rival.radarTargets(targets);
    expect(targets[0]?.airborne).toBe(true);
    expect(targets[0]?.velocity.length()).toBeGreaterThan(1);
    const airHit = rival.position.clone().add(new THREE.Vector3(0, 4, 0));
    expect(rival.frameBlow(airHit, 0.8, 1840, new THREE.Vector3(1, 0, 0), 'frame_bunker_charged')).toBe(1);
    expect(rival.attack).toBe('jump');
    for (let i = 0; i < 15; i++) rival.update(0.05);
    expect(rival.position.distanceTo(point)).toBeLessThan(0.001);
    expect(m.playerDamage.length).toBe(jets ? 0 : 1);
    expect(m.ctx.world.objects.damageExplosivesInRadius).toHaveBeenCalledWith(point, radius, 180, 'frame_stomp');
    expect(rival.cue()).toContain('HIT VISOR');
    rival.dispose();
  });

  it.each([false, true])('commits overdrive to a lane and leaves a longer opening on a miss (dodge %s)', dodge => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5));
    rival.health = rival.maxHealth * 0.25;
    rival.update(0.05);
    expect(rival.cue()).toContain('III / RAM');
    expect(m.warnings.lane).toHaveBeenCalledOnce();
    if (dodge) m.ctx.player.position.x += 14;
    for (let i = 0; i < 20; i++) rival.update(0.05);
    expect(m.playerDamage).toHaveLength(0);
    for (let i = 0; i < 19; i++) rival.update(0.05);
    expect(m.playerDamage.filter(d => d.source === 'rival_ram')).toHaveLength(dodge ? 0 : 1);
    expect(m.ctx.world.objects.damageExplosivesInRadius).toHaveBeenCalledWith(rival.position, 4.8, 120, 'frame_charge');
    expect(m.warnings.releaseLane).toHaveBeenCalledWith(2);
    if (!dodge) {
      expect(rival.position.distanceTo(m.ctx.player.position)).toBeGreaterThan(5);
      expect(rival.position.z).toBeLessThan(m.ctx.player.position.z);
    }
    expect(rival.cue()).toContain('OPEN');
    for (let i = 0; i < 20; i++) rival.update(0.05);
    expect(rival.cue().includes('OPEN')).toBe(dodge);
    rival.dispose();
  });

  it('lets a boost kick intercept the committed ram and expose the visor', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5));
    rival.health = rival.maxHealth * 0.25;
    for (let i = 0; i < 24; i++) rival.update(0.05);
    expect(rival.attack).toBe('ram');
    expect(rival.frameBlow(rival.position.clone().setY(4), 6, 420, null, 'frame_kick')).toBe(1);
    expect(rival.cue()).toContain('HIT VISOR');
    expect(m.warnings.releaseLane).toHaveBeenCalledWith(2);
    for (let i = 0; i < 25; i++) rival.update(0.05);
    expect(rival.cue()).toContain('OPEN');
    expect(m.playerDamage).toHaveLength(0);
    rival.dispose();
  });

  it('ejects away from the stationary Frame and keeps a clear landing at each corner', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    for (const x of [PANS.x0, PANS.x1]) for (const z of [PANS.z0, PANS.z1]) {
      const yaw = Math.atan2(PANS.loop.x - x, PANS.loop.z - z);
      rival.spawn(new THREE.Vector3(x, 0, z), yaw);
      m.ctx.player.position.copy(rival.position).add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(16));
      rival.direct(rival.colliderFor('torso')!, rival.position, RIVAL_FRAME.maxHealth, 'shell', 'frame_howitzer');
      expect(rival.ejectLandingPoint.distanceTo(m.ctx.player.position)).toBeGreaterThan(6);
      expect(rival.ejectLandingPoint.distanceTo(rival.position)).toBeCloseTo(RIVAL_FRAME.ejectLandingDist);
    }
    rival.dispose();
  });

  it('keeps attacking after both arms are gone, with an uninterruptible landing and spaced missile launches', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    rival.spawn(new THREE.Vector3(-86, 0, -5));
    for (const arm of ['rotary', 'cannon'] as const) {
      rival.shot(rival.colliderFor(arm)!, rival.position, RIVAL_FRAME.armHealth, 'frame_rotary');
    }
    rival.health = rival.maxHealth * 0.55;
    rival.update(0.05);
    expect(rival.attack).toBe('jump');
    rival.direct(rival.colliderFor('torso')!, rival.position, 300, 'shell', 'frame_howitzer');
    expect(rival.staggerLeft).toBe(0);
    const launches: number[] = [];
    for (let i = 0; i < 220; i++) {
      const count = m.projectiles.length;
      rival.update(0.05);
      if (m.projectiles.length > count) launches.push(i);
    }
    expect(launches).toHaveLength(RIVAL_FRAME.missileCount);
    expect(m.projectiles.every(p => p.source === 'rival_missile')).toBe(true);
    expect(m.playerDamage.filter(d => d.source === 'rival_stomp')).toHaveLength(1);
    rival.dispose();
  });

  it('releases the charge warning on death, with no late impact after a restart', () => {
    const m = makeMockCtx();
    const rival = new RivalFrame(m.ctx, null);
    const origin = new THREE.Vector3(-86, 0, -5);
    rival.spawn(origin);
    rival.health = rival.maxHealth * 0.25;
    rival.update(0.05);
    expect(rival.attack).toBe('ram');
    rival.shot(rival.colliderFor('cockpit')!, rival.position, rival.maxHealth, 'frame_rotary');
    expect(m.warnings.releaseLane).toHaveBeenCalledWith(2);
    rival.hide();
    rival.spawn(origin);
    for (let i = 0; i < 42; i++) rival.update(0.05);
    expect(m.signals).not.toContain('harbour:ejected');
    expect(m.playerDamage).toHaveLength(0);
    expect(rival.cue()).toBe('I / BREAK AMBER JOINTS');
    rival.dispose();
  });
});


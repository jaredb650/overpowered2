/**
 * Unit & behavioral tests for the Level 1 Campaign Boss:
 * **THE COMMANDER // MK-IV BASTION EXO**
 * (`src/campaign/outpost/commanderBoss.ts`, `commanderModel.ts`, `commanderSuitModel.ts`, `director.ts`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { ExtraTarget, VehicleSystem } from '../../enemies/vehicles';
import { DynamicLightPool, MAX_LIVE_LIGHTS } from '../../render/DynamicLightPool';
import { LEVEL } from '../../world/map/outpost/plan';
import { GameHost } from '../host';
import type { CampaignHud } from '../hud';
import { OUTPOST } from '../missions/outpost';
import { MissionRunner } from '../runner';
import {
  COMMANDER_BOSS_CONFIG,
  CommanderBoss,
  type CommanderBossCallbacks,
} from './commanderBoss';

interface MockCollider {
  handle: number;
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  removed: boolean;
  setTranslation(v: { x: number; y: number; z: number }): void;
  setRotation(q: { x: number; y: number; z: number; w: number }): void;
}

function makeMockCtx() {
  let nextHandle = 1;
  const colliders: MockCollider[] = [];
  const sounds: string[] = [];
  const lane = vi.fn();
  const tracers: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[] = [];
  const explosions: { at: THREE.Vector3; radius: number }[] = [];
  const floatTexts: string[] = [];
  const feeds: string[] = [];
  const playerDamage: { amount: number; source: string; type: string }[] = [];
  const events: string[] = [];
  const telegraphZones: { at: THREE.Vector3; radius: number }[] = [];
  const scene = new THREE.Scene();

  const extras: ExtraTarget[] = [];
  const vehicles = {
    extras,
    addExtra(t: ExtraTarget) {
      if (!extras.includes(t)) extras.push(t);
    },
    removeExtra(t: ExtraTarget) {
      const i = extras.indexOf(t);
      if (i >= 0) extras.splice(i, 1);
    },
  } as unknown as VehicleSystem;

  const ctx = {
    time: { elapsed: 0, dt: 0.016, realDt: 0.016 },
    render: {
      scene,
      materials: { patch: <T>(m: T) => m },
      lights: { flash: vi.fn() },
      decals: { add: vi.fn() },
    },
    physics: {
      addStaticBox: (pos: THREE.Vector3) => {
        const handle = nextHandle++;
        const rec: MockCollider = {
          handle,
          pos: pos.clone(),
          rot: new THREE.Quaternion(),
          removed: false,
          setTranslation(v) {
            rec.pos.set(v.x, v.y, v.z);
          },
          setRotation(q) {
            rec.rot.set(q.x, q.y, q.z, q.w);
          },
        };
        colliders.push(rec);
        return rec;
      },
      raycast: () => null,
      radialImpulse: vi.fn(),
      world: {
        removeCollider: (c: { handle: number }) => {
          const found = colliders.find(x => x.handle === c.handle);
          if (found) found.removed = true;
        },
      },
    },
    player: {
      position: new THREE.Vector3(0, LEVEL.command, -64),
      eye: new THREE.Vector3(0, LEVEL.command + 1.65, -64),
      velocity: new THREE.Vector3(0, 0, 0),
      alive: true,
      takeDamage: (d: { amount: number; source: string; type: string }) => playerDamage.push(d),
      push: vi.fn(),
      launch: vi.fn(),
    },
    audio: {
      play: (id: string) => sounds.push(id),
    },
    camera: {
      addTrauma: vi.fn(),
    },
    fx: {
      tracer: (from: THREE.Vector3, to: THREE.Vector3, kind = 'bullet') => {
        tracers.push({ from: from.clone(), to: to.clone(), kind });
      },
      explosion: (at: THREE.Vector3, spec: { radius: number }) => {
        explosions.push({ at: at.clone(), radius: spec.radius });
      },
      chips: vi.fn(),
      embers: vi.fn(),
      smoke: vi.fn(),
      ring: vi.fn(),
      muzzle: vi.fn(),
      impact: vi.fn(),
      sparks: vi.fn(),
    },
    hud: {
      marker: () => vi.fn(),
      follow: () => vi.fn(),
      hitMarker: vi.fn(),
      floatText: (_at: THREE.Vector3, text: string) => floatTexts.push(text),
      feed: (text: string) => feeds.push(text),
    },
    progression: {
      award: vi.fn(),
    },
    events: {
      emit: (name: string) => events.push(name),
      on: () => vi.fn(),
    },
    enemies: {
      vehicles,
      aiWorld: {
        ctx: null as unknown as Ctx,
        player: null as unknown,
        telegraphs: {
          lane,
          zone: (at: THREE.Vector3, radius: number) => {
            telegraphZones.push({ at: at.clone(), radius });
          },
        },
      },
    },
  } as unknown as Ctx;

  (ctx.enemies as unknown as { aiWorld: { ctx: Ctx; player: unknown } }).aiWorld.ctx = ctx;
  (ctx.enemies as unknown as { aiWorld: { ctx: Ctx; player: unknown } }).aiWorld.player = ctx.player;

  return {
    ctx,
    vehicles,
    extras,
    colliders,
    sounds,
    tracers,
    explosions,
    floatTexts,
    feeds,
    playerDamage,
    events,
    lane,
    telegraphZones,
  };
}

function stepSeconds(boss: CommanderBoss, seconds: number, dt = 0.05): void {
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) boss.update(dt);
}

describe('CommanderBoss (MK-IV Bastion Exo)', () => {
  it('uploads even the hidden suit parts in one loading draw and retires the stand-ins', async () => {
    const { ctx, vehicles } = makeMockCtx();
    const boss = new CommanderBoss(ctx, vehicles);
    const geometries = new Set<THREE.BufferGeometry>();
    for (const root of [boss.officer.root, boss.suit.root]) {
      root.traverse(o => { if (o instanceof THREE.Mesh) geometries.add(o.geometry); });
    }
    const visible = () => {
      const meshes: THREE.Mesh[] = [];
      ctx.render.scene.traverseVisible(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      return meshes;
    };
    boss.warmModels();
    const stand = visible();
    expect(new Set(stand.map(m => m.geometry))).toEqual(geometries);
    expect(stand.every(m => !m.frustumCulled)).toBe(true);
    for (const mesh of stand) (mesh.onAfterRender as () => void)();
    await Promise.resolve();
    expect(visible()).toHaveLength(0);
    expect(boss.stage).toBe('hidden');
    boss.dispose();
  });

  it('shatters the whole War Room pane in one batch without leaving impact decals', () => {
    const { ctx, sounds } = makeMockCtx();
    const host = new GameHost(ctx, {} as CampaignHud);
    host.runner = new MissionRunner(OUTPOST, host);
    const glass = vi.fn();
    ctx.fx.glassBreak = glass;
    host.call('shatter', 'warGlass');
    const { at, width, height } = OUTPOST.doors.warGlass!;
    expect(glass).toHaveBeenCalledOnce();
    const [center, , half] = glass.mock.calls[0]!;
    expect(center.toArray()).toEqual([at[0], at[1] + height / 2, at[2]]);
    expect([half.x, half.y]).toEqual([width / 2, height / 2]);
    expect(ctx.fx.impact).not.toHaveBeenCalled();
    expect(sounds).toContain('glass_break');
  });

  it('keeps the scene light count fixed through the glass burst, retreat and redeploy', () => {
    const { ctx, vehicles, tracers } = makeMockCtx();
    const pool = new DynamicLightPool(ctx.render.scene);
    ctx.render.lights = pool;
    const boss = new CommanderBoss(ctx, vehicles);
    const live = () => {
      pool.update(1 / 60, ctx.player.eye);
      let count = 0;
      ctx.render.scene.traverseVisible(o => { if (o instanceof THREE.PointLight) count++; });
      expect(count).toBe(MAX_LIVE_LIGHTS);
      return pool.getLiveLights().filter(l => l.intensity > 0);
    };

    expect(live()).toHaveLength(0);
    boss.stageInWarRoom();
    expect(live().length).toBeGreaterThan(0);
    boss.startWarRoomIntro();
    const c = COMMANDER_BOSS_CONFIG;
    stepSeconds(boss, c.introWalkSeconds + c.introClimbSeconds + c.introPowerupSeconds + 0.3);
    expect(boss.stage).toBe('intro_burst');
    expect(tracers.length).toBeGreaterThan(0);
    expect(live().length).toBeGreaterThan(2); // cabin, reactor and a pooled flash
    stepSeconds(boss, c.introBurstSeconds + 1);
    expect(boss.stage).toBe('intro_retreat');
    pool.update(1); // expire the last shot
    const lamps = live();
    expect(lamps).toHaveLength(2);
    for (const lamp of lamps) expect(lamp.position.distanceTo(boss.position)).toBeLessThan(3);
    boss.hide();
    expect(live()).toHaveLength(0);
    boss.startRooftopDirect();
    expect(live()).toHaveLength(2);
    boss.dispose();
    expect(live()).toHaveLength(0);
  });

  it('stages the on-foot Commander and dormant open-cockpit suit behind warGlass', () => {
    const m = makeMockCtx();
    const boss = new CommanderBoss(m.ctx, m.vehicles);
    boss.stageInWarRoom();

    expect(boss.stage).toBe('war_room_standby');
    expect(boss.officer.root.visible).toBe(true);
    expect(boss.suit.root.visible).toBe(true);
    expect(boss.officer.root.parent).toBe(m.ctx.render.scene);
    expect(boss.targetable).toBe(false);
    expect(boss.hudState.visible).toBe(false);
    expect(boss.position.y).toBe(LEVEL.command);

    boss.dispose();
  });

  it('plays the full War Room intro: walk -> climb into cockpit -> powerup -> minigun burst shatters glass -> stair retreat -> rooftop ready', () => {
    const m = makeMockCtx();
    let glassShatters = 0;
    let retreats = 0;
    let rooftopReadies = 0;
    const callbacks: CommanderBossCallbacks = {
      onGlassShatter: () => glassShatters++,
      onRetreatStart: () => retreats++,
      onRooftopReady: () => rooftopReadies++,
    };
    const boss = new CommanderBoss(m.ctx, m.vehicles, callbacks);
    boss.stageInWarRoom();
    boss.startWarRoomIntro();

    expect(boss.stage).toBe('intro_walk');
    expect(m.extras).toContain(boss);

    // Advance through walk into climb
    stepSeconds(boss, COMMANDER_BOSS_CONFIG.introWalkSeconds + 0.1);
    expect(boss.stage).toBe('intro_climb');

    // Finish climb: Commander officer should now be seated inside suit.pilotMount!
    stepSeconds(boss, COMMANDER_BOSS_CONFIG.introClimbSeconds + 0.1);
    expect(boss.stage).toBe('intro_powerup');
    expect(boss.officer.root.parent).toBe(boss.suit.pilotMount);
    expect(boss.officer.root.visible).toBe(true);
    expect(boss.hudState.visible).toBe(true);

    // Finish powerup -> minigun burst shatters warGlass
    stepSeconds(boss, COMMANDER_BOSS_CONFIG.introPowerupSeconds + 0.35);
    expect(boss.stage).toBe('intro_burst');
    expect(glassShatters).toBe(1);
    expect(m.tracers.length).toBeGreaterThan(0);

    // Finish burst -> retreat up stairs
    stepSeconds(boss, COMMANDER_BOSS_CONFIG.introBurstSeconds);
    expect(boss.stage).toBe('intro_retreat');
    expect(retreats).toBe(1);

    // Verify retreat HP floor protects rooftop boss battle
    const torsoCol = m.colliders[3]!;
    for (let i = 0; i < 40; i++) {
      boss.direct(torsoCol as never, boss.position, 400, 'rocket', 'rocket');
    }
    expect(boss.health).toBeGreaterThanOrEqual(
      COMMANDER_BOSS_CONFIG.maxHealth * COMMANDER_BOSS_CONFIG.retreatMinHpFrac - 0.01,
    );

    // Advance until arrival on Comms Roof
    stepSeconds(boss, 8.0);
    expect(boss.stage).toBe('rooftop_p1');
    expect(rooftopReadies).toBe(1);
    const shots = m.tracers.length;
    stepSeconds(boss, 10);
    expect(boss.hudState.currentAttack).toBe('none');
    expect(m.tracers.length).toBe(shots);
    expect(m.telegraphZones).toHaveLength(0);
    m.ctx.player.position.set(-13, LEVEL.roof, -65);
    stepSeconds(boss, 1.5);
    expect(boss.hudState.currentAttack).toBe('minigun_burst');
    expect(boss.position.y).toBe(LEVEL.roof);

    boss.dispose();
  });

  it('deflects small arms on the ballistic shield, staggers & shears it to rockets, and crits cockpit/reactor', () => {
    const m = makeMockCtx();
    let shieldBroken = 0;
    const boss = new CommanderBoss(m.ctx, m.vehicles, {
      onShieldBroken: () => shieldBroken++,
    });
    boss.startRooftopDirect();
    boss.update(0.05);

    const [shieldCol, cockpitCol, reactorCol] = m.colliders;
    expect(shieldCol).toBeDefined();
    expect(cockpitCol).toBeDefined();
    expect(reactorCol).toBeDefined();

    // Small-arms shot on shield: tiny hull chip, no stagger
    const hp0 = boss.health;
    const sh0 = boss.shieldHealth;
    boss.shot(shieldCol as never, shieldCol!.pos, 20, 'smg');
    expect(boss.hudState.staggered).toBe(false);
    expect(sh0 - boss.shieldHealth).toBeLessThan(10);
    expect(hp0 - boss.health).toBeLessThan(10);

    // Direct rocket on shield: triggers stagger & heavy shield damage
    boss.direct(shieldCol as never, shieldCol!.pos, 200, 'rocket', 'rocket');
    expect(boss.hudState.staggered).toBe(true);
    expect(boss.shieldHealth).toBeLessThan(sh0);

    // Break shield completely with rockets
    for (let i = 0; i < 5 && boss.shieldState !== 'sheared'; i++) {
      boss.direct(shieldCol as never, shieldCol!.pos, 200, 'rocket', 'rocket');
    }
    expect(boss.shieldState).toBe('sheared');
    expect(shieldBroken).toBe(1);

    // Armored torso vs Cockpit window crit vs Rear thermal reactor crit
    const torsoCol = m.colliders[3]!;
    const hpBeforeTorso = boss.health;
    boss.shot(torsoCol as never, torsoCol.pos, 40, 'smg');
    const torsoDmg = hpBeforeTorso - boss.health;

    const hpBeforeCockpit = boss.health;
    boss.shot(cockpitCol as never, cockpitCol!.pos, 40, 'smg');
    const cockpitDmg = hpBeforeCockpit - boss.health;

    const hpBeforeReactor = boss.health;
    boss.shot(reactorCol as never, reactorCol!.pos, 40, 'smg');
    const reactorDmg = hpBeforeReactor - boss.health;

    expect(cockpitDmg).toBeGreaterThan(torsoDmg);
    expect(reactorDmg).toBeGreaterThan(cockpitDmg);

    boss.dispose();
  });

  it('locks a charge to its warning lane and exposes the suit when the player dodges behind cover', () => {
    const m = makeMockCtx();
    const boss = new CommanderBoss(m.ctx, m.vehicles);
    boss.startRooftopDirect();
    m.ctx.player.position.set(0, LEVEL.roof, -48);
    boss.health = boss.maxHealth * 0.6;
    boss.update(0.016);
    expect(boss.hudState.warning).toContain('CHARGE');
    expect(m.lane).toHaveBeenCalledOnce();
    const z = boss.position.z;
    m.ctx.player.position.x = 10;
    stepSeconds(boss, 0.7);
    expect(boss.position.z).toBe(z);
    stepSeconds(boss, 0.85);
    expect(boss.position.x).toBeCloseTo(0);
    expect(boss.position.z).toBeCloseTo(-52.65);
    expect(boss.hudState.opening).toBeGreaterThan(1.5);
    expect(boss.hudState.warning).toContain('EXPOSED');
    expect(m.playerDamage).toHaveLength(0);
    boss.dispose();
  });

  it('preserves the weak point reward even for the campaign autocannon', () => {
    const m = makeMockCtx();
    const boss = new CommanderBoss(m.ctx, m.vehicles);
    boss.startRooftopDirect();
    const hit = (index: number) => {
      const hp = boss.health, zone = m.colliders[index]!;
      boss.direct(zone as never, zone.pos, 99999, 'rocket', 'autocannon');
      return hp - boss.health;
    };
    const hull = hit(3), cockpit = hit(1), reactor = hit(2);
    expect(hull).toBeGreaterThan(0);
    expect(cockpit).toBeGreaterThan(hull);
    expect(reactor).toBeGreaterThan(cockpit);
    expect(boss.health).toBeGreaterThan(boss.maxHealth * 0.8);
    boss.dispose();
  });

  it('cancels pending impacts when the suit collapses', () => {
    const m = makeMockCtx();
    const boss = new CommanderBoss(m.ctx, m.vehicles);
    boss.startRooftopDirect();
    m.ctx.player.position.set(14, LEVEL.roof, -50);
    for (let i = 0; i < 300 && m.telegraphZones.length === 0; i++) boss.update(0.05);
    expect(m.telegraphZones.length).toBeGreaterThan(0);
    boss.health = 1;
    boss.direct(m.colliders[2] as never, boss.position, 120, 'rocket', 'rocket');
    expect(boss.hudState.mortarActive).toBe(false);
    const damage = m.playerDamage.length;
    stepSeconds(boss, 6);
    expect(boss.stage).toBe('dead');
    expect(m.playerDamage).toHaveLength(damage);
    boss.dispose();
  });

  it('escalates through Phases 2 & 3, fires dorsal mortars, and rewards baiting Phase 3 self-mortars', () => {
    const m = makeMockCtx();
    const phases: number[] = [];
    let selfMortarHits = 0;
    const boss = new CommanderBoss(m.ctx, m.vehicles, {
      onPhaseChange: (p) => phases.push(p),
      onSelfMortarHit: () => selfMortarHits++,
    });
    boss.startRooftopDirect();
    // Place player on the Comms Roof at mid-range
    m.ctx.player.position.set(0, LEVEL.roof, -48);
    m.ctx.player.eye.set(0, LEVEL.roof + 1.65, -48);

    const reactorCol = m.colliders[2]!;

    // Push into Phase 2 (< 65% HP)
    for (let i = 0; i < 40 && boss.phase < 2; i++) {
      boss.direct(reactorCol as never, reactorCol!.pos, 180, 'rocket', 'rocket');
      boss.update(0.05);
    }
    expect(phases).toContain(2);
    expect(boss.stage).toBe('rooftop_p2');

    // Push into Phase 3 (< 35% HP): shield automatically shears off
    for (let i = 0; i < 40 && boss.phase < 3; i++) {
      boss.direct(reactorCol as never, reactorCol!.pos, 180, 'rocket', 'rocket');
      boss.update(0.05);
    }
    expect(phases).toContain(3);
    expect(boss.stage).toBe('rooftop_p3');
    expect(boss.shieldState).toBe('sheared');

    // Keep player right beside the Commander so Phase 3 danger-close mortars drop on both of them!
    // Advance until at least one mortar barrage triggers and lands on him.
    for (let i = 0; i < 320; i++) {
      m.ctx.player.position.set(boss.position.x + 1.5, LEVEL.roof, boss.position.z + 1.5);
      m.ctx.player.eye.set(boss.position.x + 1.5, LEVEL.roof + 1.65, boss.position.z + 1.5);
      boss.update(0.05);
      if (selfMortarHits > 0) break;
    }

    expect(m.telegraphZones.length).toBeGreaterThan(0);
    expect(m.explosions.length).toBeGreaterThan(0);
    expect(selfMortarHits).toBeGreaterThan(0);

    boss.dispose();
  });

  it('ejects before detonation and hands off a living pilot, even with a busy pool', () => {
    const m = makeMockCtx();
    const beats: string[] = [];
    let poolBusy = true;
    const land = vi.fn((p: THREE.Vector3) => {
      expect(p.y).toBe(LEVEL.roof);
      expect(p.distanceTo(boss.position)).toBeGreaterThan(1.9);
      beats.push('land');
      if (!poolBusy) return true;
      poolBusy = false;
      return false;
    });
    const boss = new CommanderBoss(m.ctx, m.vehicles, {
      onEject: () => beats.push('eject'),
      onExploded: () => beats.push('blast'),
      onPilotLanded: land,
    });
    boss.startRooftopDirect();
    boss.update(0.05);

    const reactorCol = m.colliders[2]!;
    for (let i = 0; i < 60 && boss.stage !== 'dying'; i++) {
      boss.direct(reactorCol as never, reactorCol!.pos, 250, 'rocket', 'rocket');
    }

    expect(boss.stage).toBe('dying');
    expect(boss.health).toBe(0);
    expect(boss.targetable).toBe(false);
    expect(beats).toEqual(['eject']);
    expect(m.explosions).toHaveLength(0);
    stepSeconds(boss, 0.75);
    expect(boss.officer.root.parent).toBe(m.ctx.render.scene);
    expect(boss.officer.root.position.y).toBeGreaterThan(LEVEL.roof + 3);
    expect(m.sounds).toContain('bastion_eject');
    expect(m.explosions).toHaveLength(0);
    stepSeconds(boss, 0.5);
    expect(beats).toEqual(['eject', 'blast']);
    expect(m.explosions).toHaveLength(1);
    expect(boss.officer.root.visible).toBe(true);
    stepSeconds(boss, 2);
    expect(beats).toEqual(['eject', 'blast', 'land', 'land']);
    expect(m.events).not.toContain('commander:fulfilled');
    expect(boss.stage).toBe('dead');
    expect(boss.officer.root.visible).toBe(false);
    expect(boss.hudState.visible).toBe(false);
    boss.startRooftopDirect();
    expect(boss.officer.root.parent).toBe(boss.suit.pilotMount);
    expect(boss.officer.root.visible).toBe(true);

    boss.dispose();
    expect(m.extras).not.toContain(boss);
    expect(m.colliders.every(c => c.removed)).toBe(true);
  });
});

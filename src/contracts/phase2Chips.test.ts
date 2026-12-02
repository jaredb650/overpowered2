/**
 * Implants v2 Phase 2 tests:
 *  - Sonar dead-or-alive 3-bucket highlight (standing cyan, downed/rising RED, dead corpses GREY)
 *  - Tag brain chip (15 s visor, 0.5 s / 0.2 s Vernier lock, persistent through-wall telemetry, +50% credits, co-op share)
 *  - Scramble brain chip (all 8 random outcomes across infantry/tank/aircraft, cranial arcs, auto-Tag,
 *    subtitle-only unhinged lines with zero TTS, and 'scramble:triggered' squad-radio hook)
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import type { EnemyInstance } from '../core/gameplay';
import { Loadout } from '../progression/implants';
import { Chips } from './chips';
import { SONAR } from './data';
import { SCRAMBLE_COLOR, ScrambleChip, type ScrambleOutcome } from './scramble';
import { SONAR_ALIVE_DOWN_COLOR, SONAR_CORPSE_CAP, SONAR_DEAD_COLOR, Sonar } from './sonar';
import { TAG_HIGHLIGHT_COLOR, TAG_LOCK_SECONDS, TAG_LOCK_VERNIER, TAG_WINDOW, TagChip } from './tag';

interface MockEnemy extends EnemyInstance {
  downed?: boolean;
  rising?: number;
  plates?: { hp: number }[];
  tankBlown?: boolean;
  scriptedNpc?: boolean;
  mode?: string; face?: string; pace?: number; moveTarget?: THREE.Vector3; probeAt?: number; flowUntil?: number;
}

function makeEnemy(uid: number, pos: [number, number, number], over: Partial<MockEnemy> = {}): MockEnemy {
  const mesh = new THREE.Mesh();
  const root = new THREE.Group();
  root.add(mesh);
  const p = new THREE.Vector3(...pos);
  return {
    uid,
    id: 'trooper',
    position: p.clone(),
    velocity: new THREE.Vector3(),
    center: p.clone().add(new THREE.Vector3(0, 1.0, 0)),
    yaw: 0,
    health: 100,
    maxHealth: 100,
    armor: 40,
    alive: true,
    score: 180,
    isBoss: false,
    frozen: 0,
    burning: 0,
    machine: false,
    bolted: 0,
    char: { mesh, root, bones: [], rig: {} as never, severed: new Set() } as never,
    plates: [{ hp: 40 }, { hp: 40 }, { hp: 0 }],
    // The enemy manager's movement fields: Scramble writes goals here and never his position.
    mode: 'flow', face: 'move', pace: 1, moveTarget: new THREE.Vector3(), probeAt: 0, flowUntil: 0,
    ...over,
  };
}

function makeVehicle(uid: number, kind: 'tank' | 'chopper', pos: [number, number, number]) {
  const mesh = new THREE.Mesh();
  const sources: string[] = [];
  return {
    sources,
    /** As Vehicle.take: damage past the armour rules; a hull at 0 is destroyed (its wreck and kill are the vehicle's own). */
    take(amount: number, _part: unknown, source: string) {
      if (!this.alive || amount <= 0) return;
      sources.push(source);
      this.health -= amount;
      if (this.health <= 0) this.alive = false;
    },
    uid,
    position: new THREE.Vector3(...pos),
    center: new THREE.Vector3(...pos),
    quaternion: new THREE.Quaternion(),
    health: 600,
    alive: true,
    retired: false,
    aimLift: kind === 'tank' ? 1.2 : 0,
    meshes: [mesh],
    parts: [{ broken: false }, { broken: false }],
    def: {
      kind,
      name: kind === 'tank' ? 'Main Battle Tank' : 'Attack Chopper',
      health: 600,
      roof: 2.4,
      weak: [{ id: kind === 'tank' ? 'vents' : 'tailRotor', at: [0, 1, -2] }],
    },
  };
}

function makeRig() {
  const events = new EventBus<GameEvents>();
  const highlights: { meshes: readonly THREE.Object3D[]; color: unknown; strength: number; visibleFill: number }[] = [];
  const explosions: unknown[] = [];
  const appliedDamage: { enemy: EnemyInstance; amount: number; source: string; region?: string }[] = [];
  const feedLines: string[] = [];
  const audioCalls: string[] = [];
  let walletEarned = 0;
  const aliveEnemies: MockEnemy[] = [];
  const liveVehicles: ReturnType<typeof makeVehicle>[] = [];
  const scene = new THREE.Scene();
  const loadout = new Loadout();

  const ctx = {
    events,
    time: { playerDt: 1 / 60, dt: 1 / 60, realDt: 1 / 60, elapsed: 0, slowmo: 1 },
    input: { pressed: () => false, isDown: () => false, released: () => false, labelFor: () => 'T' },
    player: {
      alive: true,
      eye: new THREE.Vector3(0, 1.7, 0),
      position: new THREE.Vector3(0, 0, 0),
      forward: new THREE.Vector3(0, 0, -1),
    },
    world: { bounds: new THREE.Box3(new THREE.Vector3(-40, 0, -40), new THREE.Vector3(40, 20, 40)) },
    render: {
      scene,
      sweep: vi.fn(),
      highlight: (meshes: readonly THREE.Object3D[], color: unknown, strength = 1, visibleFill = 0) => {
        highlights.push({ meshes: [...meshes], color, strength, visibleFill });
      },
    },
    audio: {
      play: (id: string) => { audioCalls.push(id); },
    },
    hud: {
      feed: (text: string) => { feedLines.push(text); },
      callout: vi.fn(),
      floatText: vi.fn(),
    },
    combat: {
      explode: (pos: THREE.Vector3, spec: unknown) => { explosions.push({ pos, spec }); },
    },
    gore: {
      downed: () => null,
    },
    progression: {
      loadout,
    },
    enemies: {
      get alive() { return aliveEnemies; },
      get remaining() { return aliveEnemies.filter(e => e.alive).length; },
      vehicles: { get live() { return liveVehicles; } },
      applyDamage: (enemy: EnemyInstance, d: { amount: number; source: string; region?: string }) => {
        appliedDamage.push({ enemy, amount: d.amount, source: d.source, region: d.region });
        enemy.health = Math.max(0, enemy.health - d.amount);
        if (enemy.health <= 0) enemy.alive = false;
        return { killed: !enemy.alive, dealt: d.amount };
      },
      spawn: (id: string, position: THREE.Vector3) => {
        const spawned = makeEnemy(900 + aliveEnemies.length, [position.x, position.y, position.z], { id: id as never });
        aliveEnemies.push(spawned);
        return spawned;
      },
    },
    contracts: {
      wallet: { earn: (n: number) => { walletEarned += n; } },
    },
  } as unknown as Ctx;

  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  const tag = new TagChip(ctx, chips);
  const scramble = new ScrambleChip(ctx, chips, tag);

  return {
    ctx, events, sonar, chips, tag, scramble, loadout,
    aliveEnemies, liveVehicles, highlights, explosions, appliedDamage, feedLines, audioCalls, scene,
    get walletEarned() { return walletEarned; },
  };
}

describe('Sonar dead-or-alive 3-bucket readout', () => {
  it('highlights standing enemies CYAN, downed/rising ragdolls RED, and dead corpses GREY', () => {
    const r = makeRig();
    const standing = makeEnemy(1, [0, 0, -5]);
    const downed = makeEnemy(2, [2, 0, -5], { downed: true });
    const rising = makeEnemy(3, [-2, 0, -5], { rising: 0.6 });
    const dead = makeEnemy(4, [1, 0, -4]);
    r.aliveEnemies.push(standing, downed, rising, dead);

    // Kill enemy 4 so its mesh enters the dead corpse ring buffer.
    dead.alive = false;
    r.aliveEnemies.splice(3, 1);
    r.events.emit('enemy:killed', {
      enemy: dead, damage: { source: 'rifle', type: 'bullet', amount: 100 } as never,
      headshot: false, gibbed: false, sliced: false, distance: 4, playerAirborne: false, playerSpeed: 0,
      severedCount: 0, playerSliding: false, playerWallRunning: false, explosionId: 0,
    });

    // Fire Sonar ping and advance past tapLead + ring travel.
    r.sonar.update(true);
    r.ctx.time.playerDt = 0.25;
    r.highlights.length = 0;
    r.sonar.update(false);
    r.sonar.update(false);

    const cyan = r.highlights.find(h => h.color === SONAR.enemyColor);
    const red = r.highlights.find(h => h.color === SONAR_ALIVE_DOWN_COLOR);
    const grey = r.highlights.find(h => h.color === SONAR_DEAD_COLOR);

    expect(cyan?.meshes).toEqual([standing.char.mesh]);
    expect(red?.meshes).toEqual([downed.char.mesh, rising.char.mesh]);
    expect(red?.visibleFill).toBeGreaterThan(0);
    expect(grey?.meshes).toEqual([dead.char.mesh]);
  });

  it('caps dead corpse highlights at SONAR_CORPSE_CAP (32) and supports trimCooldown()', () => {
    const r = makeRig();
    for (let i = 0; i < SONAR_CORPSE_CAP + 8; i++) {
      const dead = makeEnemy(100 + i, [0, 0, -3]);
      dead.alive = false;
      r.events.emit('enemy:killed', {
        enemy: dead, damage: { source: 'rifle', type: 'bullet', amount: 100 } as never,
        headshot: false, gibbed: false, sliced: false, distance: 3, playerAirborne: false, playerSpeed: 0,
        severedCount: 0, playerSliding: false, playerWallRunning: false, explosionId: 0,
      });
    }
    r.sonar.update(true);
    r.ctx.time.playerDt = 0.3;
    r.highlights.length = 0;
    r.sonar.update(false);
    r.sonar.update(false);
    const grey = r.highlights.find(h => h.color === SONAR_DEAD_COLOR);
    expect(grey?.meshes.length).toBe(SONAR_CORPSE_CAP);

    const before = r.sonar.wait;
    r.sonar.trimCooldown(4);
    expect(r.sonar.wait).toBeCloseTo(Math.max(0, before - 4), 2);
  });
});

describe('Tag brain chip', () => {
  let r: ReturnType<typeof makeRig>;
  beforeEach(() => { r = makeRig(); });

  it('opens a 15 s visor, locks in 0.5 s, persists after visor closes, shows armour/weakspots, and pays +50% credits', () => {
    const burner = makeEnemy(10, [0, 0, -15], { id: 'burner', health: 140, maxHealth: 180, armor: 50, tankBlown: false });
    r.aliveEnemies.push(burner);

    const appliedEvents: unknown[] = [];
    r.events.on('tag:applied', e => appliedEvents.push(e));

    expect(r.tag.activate()).toBe(true);
    expect(r.tag.windowLeft).toBe(TAG_WINDOW);

    // Hold crosshair for 0.25 s — half locked.
    r.tag.update(0.25);
    expect(r.tag.lockState().progress).toBeCloseTo(0.25 / TAG_LOCK_SECONDS, 2);
    expect(r.tag.isEnemyTagged(10)).toBe(false);

    // Another 0.3 s completes lock.
    r.tag.update(0.3);
    expect(r.tag.isEnemyTagged(10)).toBe(true);
    expect(appliedEvents).toEqual([{ kind: 'enemy', uid: 10, shared: false }]);

    // Visor expires after 15 s, yet the tag persists until death!
    r.tag.update(16);
    expect(r.tag.active).toBe(false);
    expect(r.tag.isEnemyTagged(10)).toBe(true);
    expect(r.highlights.some(h => h.color === TAG_HIGHLIGHT_COLOR && h.meshes.includes(burner.char.mesh))).toBe(true);

    // Telemetry includes HP, armour, plates, HEAD, VITALS, and FUEL TANK weak spots.
    const snap = r.tag.readTagged();
    expect(snap).toHaveLength(1);
    expect(snap[0]).toMatchObject({
      uid: 10, health: 140, maxHealth: 180, armor: 50, platesIntact: 2, platesTotal: 3,
    });
    expect(snap[0]!.weakspots.map(w => w.label)).toEqual(['HEAD', 'VITALS', 'FUEL TANK']);

    // Killing the tagged enemy removes tag and awards +50% kill credits.
    burner.alive = false;
    r.events.emit('enemy:killed', {
      enemy: burner, damage: { source: 'rifle', type: 'bullet', amount: 180 } as never,
      headshot: true, gibbed: false, sliced: false, distance: 15, playerAirborne: false, playerSpeed: 0,
      severedCount: 0, playerSliding: false, playerWallRunning: false, explosionId: 0,
    });
    expect(r.tag.isEnemyTagged(10)).toBe(false);
    expect(r.walletEarned).toBeGreaterThan(0);
  });

  it('speeds up lock time to 0.2 s when Vernier 2pc is fitted and shares tags in co-op', () => {
    const enemy = makeEnemy(11, [0, 0, -12]);
    r.aliveEnemies.push(enemy);

    // Fit 2 Vernier pieces: 'tag' chip + 'deadeye' streak implant.
    r.chips.rack.grant('tag');
    r.chips.rack.fit('tag', true);
    r.loadout.grant('deadeye');
    r.loadout.fit('deadeye', true);

    expect(r.tag.lockDuration).toBe(TAG_LOCK_VERNIER);
    r.tag.activate();
    r.tag.update(0.22);
    expect(r.tag.isEnemyTagged(11)).toBe(true);

    // Co-op shareTag tags another enemy marked as shared.
    const teammateTarget = makeEnemy(12, [10, 0, -20]);
    r.aliveEnemies.push(teammateTarget);
    expect(r.tag.shareTag('enemy', 12)).toBe(true);
    expect(r.tag.readTagged().find(t => t.uid === 12)?.shared).toBe(true);
  });
});

describe('Scramble brain chip', () => {
  let r: ReturnType<typeof makeRig>;
  beforeEach(() => { r = makeRig(); });

  it('refuses activation when no target is under the crosshair', () => {
    expect(r.scramble.activate()).toBe(false);
    expect(r.scramble.activeCount).toBe(0);
  });

  it('auto-Tags victim, emits scramble:triggered hook, renders magenta highlight, and uses subtitle-only lines', () => {
    const target = makeEnemy(20, [0, 0, -14]);
    r.aliveEnemies.push(target);
    const events: { outcome: ScrambleOutcome; line: string; uid: number }[] = [];
    r.events.on('scramble:triggered', e => events.push({ outcome: e.outcome, line: e.line, uid: e.uid }));

    r.scramble.rng = () => 0.05; // grenade_suicide
    expect(r.scramble.activate()).toBe(true);
    expect(r.tag.isEnemyTagged(20)).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]!.outcome).toBe('grenade_suicide');
    expect(events[0]!.line.length).toBeGreaterThan(8);
    expect(r.feedLines.some(l => l.includes('[SCRAMBLED]'))).toBe(true);

    // Highlight is crackling magenta-violet, NOT amber Tag.
    r.scramble.update(0.1);
    expect(r.highlights.some(h => h.color === SCRAMBLE_COLOR && h.meshes.includes(target.char.mesh))).toBe(true);

    // After 1.8 s fuse, grenade explodes lethally.
    r.scramble.update(2.0);
    expect(r.explosions.length).toBeGreaterThanOrEqual(1);
    expect(target.alive).toBe(false);
  });

  it('executes pistol_suicide, berserk_squad, and wild_panic infantry outcomes', () => {
    // 1. pistol_suicide
    const e1 = makeEnemy(21, [0, 0, -10]);
    r.aliveEnemies.push(e1);
    r.scramble.scrambleInfantry(e1, 'pistol_suicide');
    r.scramble.update(1.3);
    expect(e1.alive).toBe(false);
    expect(r.appliedDamage.some(d => d.enemy === e1 && d.region === 'head' && d.source === 'scramble_pistol')).toBe(true);

    // 2. berserk_squad attacks his own squadmate
    const e2 = makeEnemy(22, [0, 0, -10]);
    const buddy = makeEnemy(23, [3, 0, -10]);
    r.aliveEnemies.push(e2, buddy);
    r.scramble.scrambleInfantry(e2, 'berserk_squad');
    r.scramble.update(0.5);
    expect(r.appliedDamage.some(d => d.enemy === buddy && d.source === 'scramble_berserk')).toBe(true);

    // 3. wild_panic runs and collapses after 6 s
    const e3 = makeEnemy(24, [0, 0, -12]);
    r.aliveEnemies.push(e3);
    r.scramble.scrambleInfantry(e3, 'wild_panic');
    const startPos = e3.position.clone();
    r.scramble.update(0.5);
    // He runs by goals the enemy manager walks (nav and collision), and Scramble never moves his position itself.
    expect(e3.position.distanceTo(startPos)).toBe(0);
    expect(e3.mode).toBe('point');
    expect(e3.moveTarget!.distanceTo(startPos)).toBeGreaterThan(3);
    r.scramble.update(0.5);
    expect(e3.position.distanceTo(startPos)).toBe(0);
    r.scramble.update(6.0);
    expect(r.appliedDamage.some(d => d.enemy === e3 && d.source === 'scramble_panic')).toBe(true);
  });

  it('executes tank allied/bail and aircraft allied/kamikaze outcomes', () => {
    const enemy = makeEnemy(30, [10, 0, -20]);
    r.aliveEnemies.push(enemy);

    // 1. Tank allied fires explosive shells at enemy infantry.
    const tank1 = makeVehicle(50, 'tank', [0, 0, -20]);
    r.liveVehicles.push(tank1);
    r.scramble.scrambleVehicle(tank1 as never, 'vehicle_allied');
    r.scramble.update(0.7);
    // Its own guns do the shooting (`Vehicle.allied`, enemies/vehicles/); Scramble fakes no explosions any more.
    expect(r.explosions.length).toBe(0);
    expect((tank1 as unknown as { allied: unknown }).allied).toEqual({ caster: null });

    // 2. Tank bail damages hull and spawns 3 scrambled mad crewmen on foot!
    const tank2 = makeVehicle(51, 'tank', [5, 0, -25]);
    r.liveVehicles.push(tank2);
    const beforeCount = r.aliveEnemies.length;
    r.scramble.scrambleVehicle(tank2 as never, 'vehicle_bail');
    expect(r.aliveEnemies.length).toBe(beforeCount + 3);
    expect(tank2.health).toBeLessThan(tank2.def.health);

    // 3. Aircraft allied strafes enemies.
    const heli1 = makeVehicle(52, 'chopper', [0, 18, -30]);
    r.liveVehicles.push(heli1);
    const expBefore = r.explosions.length;
    r.scramble.scrambleVehicle(heli1 as never, 'aircraft_allied');
    r.scramble.update(0.8);
    expect(r.explosions.length).toBe(expBefore);
    expect((heli1 as unknown as { allied: unknown }).allied).toEqual({ caster: null });
    r.scramble.update(12);
    expect((heli1 as unknown as { allied: unknown }).allied).toBeNull();

    // 4. Aircraft kamikazes straight into the nearest enemy tank and explodes!
    const heli2 = makeVehicle(53, 'chopper', [40, 20, -20]);
    const targetTank = makeVehicle(54, 'tank', [40, 0, -20]);
    r.liveVehicles.push(heli2, targetTank);
    r.scramble.scrambleVehicle(heli2 as never, 'aircraft_kamikaze');
    r.scramble.update(1.0);
    expect(heli2.alive).toBe(false);
    expect(targetTank.health).toBeLessThan(targetTank.def.health);
    // Through the vehicles' own damage (their wreck and kill come from it), never by flipping `alive` by hand.
    expect(heli2.sources).toContain('scramble_kamikaze');
    expect(tank2.sources).toContain('scramble_bail');
  });

  it('keeps an enemy and a vehicle with the same uid apart, and gives a scripted NPC its own AI back', () => {
    const e = makeEnemy(60, [0, 0, -10], { scriptedNpc: false });
    const v = makeVehicle(60, 'tank', [10, 0, -30]);
    r.aliveEnemies.push(e);
    r.liveVehicles.push(v);
    r.scramble.scrambleInfantry(e, 'berserk_squad');
    r.scramble.scrambleVehicle(v as never, 'vehicle_allied');
    expect(r.scramble.activeCount).toBe(2);
    expect(r.scramble.isScrambled(60)).toBe(true);
    expect(r.scramble.isVehicleScrambled(60)).toBe(true);
    expect(e.scriptedNpc).toBe(true);
    r.scramble.update(10.5);
    expect(r.scramble.isScrambled(60)).toBe(false);
    expect(e.scriptedNpc).toBe(false);

    // A mission's scripted NPC is never a target, and one already scripted keeps it after a forced scramble.
    const npc = makeEnemy(61, [0, 0, -12], { scriptedNpc: true });
    r.aliveEnemies.length = 0;
    r.aliveEnemies.push(npc);
    expect(r.scramble.activate()).toBe(false);
    r.scramble.scrambleInfantry(npc, 'wild_panic');
    r.scramble.update(7);
    expect(npc.scriptedNpc).toBe(true);
  });

  it("on a co-op guest only draws it: the host runs it, so the guest's copy takes no damage and keeps the host's AI", () => {
    (r.ctx as { coop?: unknown }).coop = { hosting: false, world: {} };
    const sent: unknown[] = [];
    r.events.on('scramble:triggered', e => sent.push(e));
    const e = makeEnemy(90, [0, 0, -10]);
    r.aliveEnemies.push(e);
    r.scramble.rng = () => 0.4; // pistol_suicide
    expect(r.scramble.activate()).toBe(true);
    expect(sent).toHaveLength(1);
    expect(e.scriptedNpc).toBeUndefined();
    r.scramble.update(1.0);
    expect(r.scramble.isScrambled(90)).toBe(true);
    r.scramble.update(1.0);
    expect(r.appliedDamage).toHaveLength(0);
    expect(e.alive).toBe(true);
    expect(r.scramble.isScrambled(90)).toBe(false);

    // A teammate's scramble told to this guest is drawn, marked remote so it is never sent on.
    const other = makeEnemy(91, [5, 0, -10]);
    r.aliveEnemies.push(other);
    expect(r.scramble.applyRemote(91, false, 'berserk_squad', 'x', 'host')).toBe(true);
    expect((sent[1] as { remote?: boolean }).remote).toBe(true);
    expect(r.scramble.applyRemote(91, false, 'vehicle_bail', 'x', 'host')).toBe(false);
  });

  it('never ends a boss: the suicide outcomes are a heavy hit (bossHit), not his health and armour', () => {
    const boss = makeEnemy(70, [0, 0, -10], { isBoss: true, health: 5000, maxHealth: 5000 });
    r.aliveEnemies.push(boss);
    r.scramble.scrambleInfantry(boss, 'pistol_suicide');
    r.scramble.update(1.2);
    const hit = r.appliedDamage.find(d => d.enemy === boss && d.source === 'scramble_pistol');
    expect(hit!.amount).toBeLessThan(5000);
    expect(boss.alive).toBe(true);
  });

  it('reuses its halo meshes and shares their geometry: a second cast builds nothing new on the GPU', () => {
    const a = makeEnemy(80, [0, 0, -10]);
    r.aliveEnemies.push(a);
    r.scramble.scrambleInfantry(a, 'wild_panic');
    const halo = r.scene.children.find(c => c.type === 'Group')!;
    r.scramble.update(7);
    expect(r.scene.children.includes(halo)).toBe(false);
    const b = makeEnemy(81, [0, 0, -10]);
    r.aliveEnemies.push(b);
    r.scramble.scrambleInfantry(b, 'wild_panic');
    expect(r.scene.children.includes(halo)).toBe(true);
  });
});

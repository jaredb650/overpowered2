/**
 * Redesigned Thermal Brain Chip Verification (docs/proposals/implants-v2.md):
 *  - Kept with id 'thermal' and name 'Thermal' (no save migration needed)
 *  - Tap T toggles continuous through-wall enemy vision on/off (no cooldown)
 *  - Reuses shared VehicleVision highlight path (src/vehicles/vision.ts) with red-alive / grey-dead readout
 *  - Drops the AC-130 black-hot full-screen grade completely
 *  - Supports mission ThermalSources (Chancery/Desert Raid bulbs, cameras, breakers) and chips.select('thermal')
 *  - Preserves AC-130 / vehicle GRADES.thermal and Frame Sensor Cockpit THERMAL palette
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import type { EnemyInstance } from '../core/gameplay';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { cleanKit } from '../net/kit';
import { GRADES } from '../render/post/grades';
import { CHIPS, CHIP_ORDER, ChipRack, Chips, THERMAL, migrateChipId } from './chips';
import { lockWave } from './shop/data';
import { SONAR_ALIVE_DOWN_COLOR, SONAR_DEAD_COLOR, Sonar } from './sonar';

interface HighlightCall {
  meshes: THREE.Object3D[];
  color: unknown;
  strength: number;
  visibleFill: number;
}

function makeEnemy(uid: number, pos: [number, number, number], extra: Record<string, unknown> = {}): EnemyInstance {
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
    ...extra,
  } as EnemyInstance;
}

function makeThermalRig() {
  const events = new EventBus<GameEvents>();
  const highlights: HighlightCall[] = [];
  const gradeCalls: unknown[] = [];
  const tapEvents: boolean[] = [];
  const alive: EnemyInstance[] = [];
  const pressedKeys = new Set<string>();
  const downKeys = new Set<string>();
  const releasedKeys = new Set<string>();
  const player = { alive: true, parked: false, eye: new THREE.Vector3(0, 1.7, 0), position: new THREE.Vector3() };

  events.on('thermal:tap', e => tapEvents.push(e.on));

  const ctx = {
    events,
    player,
    time: { playerDt: 1 / 60, realDt: 1 / 60, dt: 1 / 60, elapsed: 0 },
    input: {
      pressed: (a: string) => pressedKeys.has(a),
      isDown: (a: string) => downKeys.has(a),
      released: (a: string) => releasedKeys.has(a),
      labelFor: () => 'T',
    },
    world: { bounds: new THREE.Box3(new THREE.Vector3(-40, 0, -40), new THREE.Vector3(40, 20, 40)) },
    enemies: { alive, remaining: 5 },
    weapons: { akimbo: false },
    render: {
      sweep: vi.fn(),
      highlight: (meshes: readonly THREE.Object3D[], color: unknown, strength = 1, visibleFill = 0) => {
        highlights.push({ meshes: [...meshes], color, strength, visibleFill });
      },
      post: {
        grade: (name: unknown) => gradeCalls.push(name),
        flash: vi.fn(),
        chromatic: vi.fn(),
      },
    },
    audio: { play: vi.fn() },
    hud: { callout: vi.fn(), feed: vi.fn() },
  } as unknown as Ctx;

  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);

  const tapT = () => {
    pressedKeys.clear();
    downKeys.clear();
    releasedKeys.clear();
    if (chips.rack.fitted.length < 2) {
      pressedKeys.add('sonar');
      chips.update();
      pressedKeys.clear();
    } else {
      pressedKeys.add('sonar');
      downKeys.add('sonar');
      chips.update();
      pressedKeys.clear();
      downKeys.clear();
      releasedKeys.add('sonar');
      chips.update();
      releasedKeys.clear();
    }
  };

  return { ctx, events, sonar, chips, alive, highlights, gradeCalls, tapEvents, player, tapT };
}

describe('Thermal brain chip (redesigned superior toggleable Sonar)', () => {
  it('stays in the v2 catalog with id thermal, costs more than Sonar, unlocks by wave 9 in Endless Humans, and needs no migration', () => {
    expect(CHIP_ORDER).toContain('thermal');
    expect(CHIPS.thermal.name).toBe('Thermal');
    expect(CHIPS.thermal.price).toBeGreaterThan(CHIPS.sonar.price);
    expect(CHIPS.thermal.cooldown).toBe(0);
    expect(lockWave('outpost', CHIPS.thermal.wave)).toBeLessThanOrEqual(FINAL_WAVE - 1);
    expect(migrateChipId('thermal')).toBe('thermal');
    expect(migrateChipId('bogus')).toBeNull();

    const kit = cleanKit({
      guns: [{ weapon: 'smg', mods: [], fitted: [], mag: 10, reserve: 30 }],
      current: 'smg',
      grenades: 1,
      stims: 1,
      implants: ['bloodthirst'],
      implantsFitted: ['bloodthirst'],
      implantSlots: 2,
      chips: ['sonar', 'thermal'],
      chipsFitted: ['thermal'],
      chipSlots: 2,
      callIns: [],
      combo: 0,
      headshots: 0,
    })!;
    expect(kit.chips).toEqual(['sonar', 'thermal']);
    expect(kit.chipsFitted).toEqual(['thermal']);
  });

  it('toggles on/off with T (no cooldown, no AC-130 black-hot grade) and selects cleanly for Desert Raid', () => {
    const r = makeThermalRig();
    // Desert Raid fits Thermal alongside issued Sonar and selects Thermal into hand.
    r.chips.rack.fit('thermal', true);
    expect(r.chips.select('thermal')).toBe(true);
    expect(r.chips.current).toBe('thermal');

    r.tapT();
    expect(r.chips.thermal).toBe(true);
    expect(r.chips.badge.lit).toBe(true);
    expect(r.chips.badge.text).toBe('ON');
    expect(r.chips.badge.fill).toBe(1);
    expect(r.tapEvents).toEqual([true]);
    // Must NEVER apply the old AC-130 black-hot full-screen grade.
    expect(r.gradeCalls).toHaveLength(0);

    // Stays on across subsequent frames without draining or expiring.
    for (let i = 0; i < 60; i++) r.chips.update();
    expect(r.chips.thermal).toBe(true);
    expect(r.gradeCalls).toHaveLength(0);

    // Tap T again toggles it cleanly off.
    r.tapT();
    expect(r.chips.thermal).toBe(false);
    expect(r.chips.badge.lit).toBe(false);
    expect(r.chips.badge.text).toBe('');
    expect(r.tapEvents).toEqual([true, false]);
  });

  it('highlights standing hostiles, RED downed-alive ragdolls, GREY dead corpses, and ThermalSources, pausing inside vehicles', () => {
    const r = makeThermalRig();
    const standing = makeEnemy(1, [0, 0, -10]);
    const downedAlive = makeEnemy(2, [3, 0, -12], { downed: true });
    const deadCorpse = makeEnemy(3, [-3, 0, -14]);
    const hotBulb = new THREE.Mesh();
    const warmBreaker = new THREE.Mesh();

    r.alive.push(standing, downedAlive);
    r.events.emit('enemy:killed', { enemy: deadCorpse, damage: { source: 'rifle', type: 'bullet', amount: 100 } } as never);
    r.chips.setThermalSources(() => ({ hot: [hotBulb], warm: [warmBreaker] }));
    r.chips.rack.fit('thermal', true);
    r.chips.select('thermal');
    r.chips.setThermal(true);

    r.highlights.length = 0;
    r.chips.update();

    const standingHl = r.highlights.find(h => h.meshes.includes(standing.char.mesh));
    const downedHl = r.highlights.find(h => h.meshes.includes(downedAlive.char.mesh));
    const deadHl = r.highlights.find(h => h.meshes.includes(deadCorpse.char.mesh));
    const hotHl = r.highlights.find(h => h.meshes.includes(hotBulb));
    const warmHl = r.highlights.find(h => h.meshes.includes(warmBreaker));

    expect(standingHl?.color).toBe(THERMAL.outlineColor);
    expect(downedHl?.color).toBe(SONAR_ALIVE_DOWN_COLOR);
    expect(deadHl?.color).toBe(SONAR_DEAD_COLOR);
    expect(hotHl).toBeDefined();
    expect(warmHl).toBeDefined();

    // Active-ragdoll standing/led enemies keep a gore.downed body with standing=true; they must still read as standing, NOT downed RED.
    (r.ctx as unknown as { gore: unknown }).gore = {
      downed: (c: unknown) => (c === standing.char ? { standing: true, led: true } : null),
    };
    r.highlights.length = 0;
    r.chips.update();
    expect(r.highlights.find(h => h.meshes.includes(standing.char.mesh))?.color).toBe(THERMAL.outlineColor);

    // While seated in a vehicle (player.parked), GunnerSeat owns VehicleVision so on-foot Thermal suppresses its highlight pass.
    r.player.parked = true;
    r.highlights.length = 0;
    r.chips.update();
    expect(r.highlights).toHaveLength(0);
    r.player.parked = false;

    // Unequipping or dying turns Thermal off cleanly.
    r.chips.rack.fit('thermal', false);
    r.chips.update();
    expect(r.chips.thermal).toBe(false);

    r.chips.rack.fit('thermal', true);
    r.chips.setThermal(true);
    expect(r.chips.thermal).toBe(true);
    r.events.emit('player:died', {} as never);
    expect(r.chips.thermal).toBe(false);
  });

  it('preserves AC-130 / vehicle GRADES.thermal and Frame Sensor Cockpit THERMAL highlight palette', () => {
    expect(GRADES.thermal).toBeDefined();
    expect(THERMAL.enemyColor).toBe('#ffffff');
    expect(THERMAL.visibleFill).toBeGreaterThan(0);
    expect(new ChipRack().owned.has('sonar')).toBe(true);
  });
});

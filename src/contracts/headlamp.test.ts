/**
 * Headlamp Brain Chip tests (src/contracts/chips.ts, src/contracts/headlamp.ts, src/weapons/watch.ts):
 *  - Catalog & Procurement entry (wave 0, price 350, Vernier Optics, no cooldown, unlocks before wave 10 in Endless Humans)
 *  - Auto-engages when fitted, toggles on/off via key T with no cooldown, persists while holding another chip or any weapon
 *  - Twin splayed SpotLights created at boot dark (zero shader recompile), wider horizontal spread than the weapon light
 *  - Respects death, unequip, reset, parked states, and straight-up/down pitch without NaN
 *  - Co-op Watcher renders wide brow floodlight for a teammate regardless of held weapon
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import { GameTime } from '../core/time';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { cleanKit } from '../net/kit';
import { FRIEND_HEADLAMP, FRIEND_TORCH, Watcher, type Shooter } from '../weapons/watch';
import { CHIPS, CHIP_ORDER, Chips, HOLD_SWITCH, migrateChipId } from './chips';
import { HEADLAMP_BEAM, HeadlampChip } from './headlamp';
import { lockWave } from './shop/data';
import { chipOffers, type ShopView } from './shop/rules';
import { Sonar } from './sonar';

const FPS = 60;

function makeRig() {
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const sounds: string[] = [];
  const callouts: string[] = [];
  const taps: boolean[] = [];
  const pressed = new Set<string>();
  const down = new Set<string>();
  const released = new Set<string>();

  events.on('headlamp:tap', e => taps.push(e.on));

  const player = {
    alive: true,
    parked: false,
    eye: new THREE.Vector3(0, 1.65, 0),
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    yaw: 0,
    pitch: 0,
  };

  const ctx = {
    time: new GameTime(),
    events,
    player,
    input: {
      pressed: (a: string) => pressed.has(a),
      isDown: (a: string) => down.has(a),
      released: (a: string) => released.has(a),
      labelFor: () => 'T',
    },
    audio: { play: (id: string) => sounds.push(id) },
    hud: { callout: (t: string) => callouts.push(t) },
    enemies: { remaining: 5, alive: [] },
    weapons: { current: 'rocket', akimbo: false, fitted: new Set() },
    world: { bounds: new THREE.Box3(new THREE.Vector3(-40, 0, -40), new THREE.Vector3(40, 20, 40)) },
    render: {
      scene,
      highlight: vi.fn(),
      sweep: vi.fn(),
    },
  } as unknown as Ctx;

  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  const headlamp = new HeadlampChip(ctx, chips);

  const frame = (t: 'down' | 'held' | 'up' | 'none' = 'none') => {
    pressed.clear();
    released.clear();
    if (t === 'down') {
      pressed.add('sonar');
      down.add('sonar');
    }
    if (t === 'up') {
      released.add('sonar');
      down.delete('sonar');
    }
    ctx.time.tick(1 / FPS);
    chips.update();
    headlamp.update();
  };

  const tapT = () => {
    if (chips.rack.fitted.length < 2) {
      frame('down');
      frame('up');
    } else {
      frame('down');
      frame('up');
    }
  };

  const holdT = (seconds: number) => {
    frame('down');
    for (let i = 1; i < Math.round(seconds * FPS); i++) frame('held');
    frame('up');
  };

  return { ctx, events, scene, player, chips, headlamp, sounds, callouts, taps, frame, tapT, holdT };
}

describe('Headlamp brain chip', () => {
  it('is listed in the catalog from wave 0, unlocks before wave 10 in Endless Humans, and passes cleanKit', () => {
    expect(CHIP_ORDER).toContain('headlamp');
    expect(CHIPS.headlamp).toMatchObject({
      id: 'headlamp',
      name: 'Headlamp',
      maker: 'vernier',
      price: 350,
      wave: 0,
      cooldown: 0,
      duration: 0,
    });
    expect(lockWave('outpost', CHIPS.headlamp.wave)).toBeLessThanOrEqual(FINAL_WAVE - 1);
    expect(migrateChipId('headlamp')).toBe('headlamp');

    const view: ShopView = {
      credits: 500, inBreak: true, cleared: 0, owned: new Set(['smg']), mods: new Set(), fitted: new Set(),
      implants: new Set(), implantsFitted: new Set(), slots: 2,
      chips: new Set(['sonar']), chipsFitted: ['sonar'], chipSlots: 2,
    };
    const offer = chipOffers(view).find(o => o.act.kind === 'chip' && o.act.id === 'headlamp')!;
    expect(offer).toMatchObject({ owned: false, fitted: false, locked: false, why: null });

    const kit = cleanKit({
      guns: [{ weapon: 'smg', mods: [], fitted: [], mag: 10, reserve: 30 }],
      current: 'smg',
      grenades: 1,
      stims: 1,
      implants: [],
      implantsFitted: [],
      implantSlots: 2,
      chips: ['sonar', 'headlamp'],
      chipsFitted: ['sonar', 'headlamp'],
      chipSlots: 2,
      callIns: [],
      combo: 0,
      headshots: 0,
    })!;
    expect(kit.chips).toEqual(['sonar', 'headlamp']);
    expect(kit.chipsFitted).toEqual(['sonar', 'headlamp']);
  });

  it('adds both SpotLights to the scene dark at boot, starts on when fitted, and toggles on/off with T', () => {
    const r = makeRig();
    expect(r.scene.children).toContain(r.headlamp.left);
    expect(r.scene.children).toContain(r.headlamp.right);
    expect(r.headlamp.active).toBe(false);
    expect(r.chips.headlamp).toBe(false);

    // Fitting Headlamp turns it on immediately so it is ready without needing an extra tap.
    r.chips.rack.fit('headlamp', true);
    expect(r.chips.headlamp).toBe(true);
    r.frame();
    expect(r.headlamp.active).toBe(true);
    expect(r.headlamp.left.intensity).toBe(HEADLAMP_BEAM.candela);
    expect(r.headlamp.right.intensity).toBe(HEADLAMP_BEAM.candela);

    // Select Headlamp and tap T -> toggles off with click + badge dims.
    expect(r.chips.select('headlamp')).toBe(true);
    r.frame();
    expect(r.chips.badge).toMatchObject({ name: 'Headlamp', lit: true, text: 'ON', fill: 1 });

    r.tapT();
    expect(r.chips.headlamp).toBe(false);
    expect(r.headlamp.active).toBe(false);
    expect(r.chips.badge).toMatchObject({ name: 'Headlamp', lit: false, text: '', fill: 0 });
    expect(r.sounds).toContain('ui_toggle');

    // Tap T again -> toggles back on with no cooldown.
    r.tapT();
    expect(r.chips.headlamp).toBe(true);
    expect(r.headlamp.active).toBe(true);
    expect(r.chips.cooldownOf('headlamp')).toBe(0);
    expect(r.chips.activeOf('headlamp')).toBe(1);
    expect(r.chips.badge).toMatchObject({ name: 'Headlamp', lit: true, text: 'ON', fill: 1 });
    expect(r.taps).toEqual([true, false, true]);
  });

  it('stays on regardless of held weapon or switching to another brain chip, and pauses cleanly on park/death/unfit', () => {
    const r = makeRig();
    r.chips.rack.fit('headlamp', true);
    r.chips.select('headlamp');
    r.frame();
    expect(r.headlamp.active).toBe(true);

    // Cycle back to Sonar via hold T: Headlamp stays illuminated.
    r.holdT(HOLD_SWITCH + 0.1);
    expect(r.chips.current).toBe('sonar');
    expect(r.chips.headlamp).toBe(true);
    expect(r.headlamp.active).toBe(true);

    // Switch weapons (heavy launcher, melee, no weapon light mod): Headlamp stays illuminated.
    (r.ctx.weapons as { current: string }).current = 'sword';
    r.frame();
    expect(r.headlamp.active).toBe(true);

    // Parked (cutscene/seat): spotlights dim while parked, then resume automatically when unparked.
    r.player.parked = true;
    r.frame();
    expect(r.chips.headlamp).toBe(true);
    expect(r.headlamp.active).toBe(false);
    r.player.parked = false;
    r.frame();
    expect(r.headlamp.active).toBe(true);

    // Death turns the headlamp off.
    r.player.alive = false;
    r.events.emit('player:died', { source: 'test' });
    r.frame();
    expect(r.chips.headlamp).toBe(false);
    expect(r.headlamp.active).toBe(false);

    // Revive, re-enable, then unfit -> turns off cleanly.
    r.player.alive = true;
    r.chips.setHeadlamp(true);
    r.frame();
    expect(r.headlamp.active).toBe(true);
    r.chips.rack.fit('headlamp', false);
    r.frame();
    expect(r.chips.headlamp).toBe(false);
    expect(r.headlamp.active).toBe(false);
  });

  it('casts twin horizontally splayed headlight beams wider than the weapon light and handles vertical pitch safely', () => {
    const r = makeRig();
    r.chips.rack.fit('headlamp', true);
    r.player.eye.set(2, 1.7, 5);
    r.player.forward.set(0, 0, -1);
    r.frame();

    // Left lamp sits left of eye and aims left; right lamp sits right and aims right.
    expect(r.headlamp.left.position.x).toBeLessThan(2);
    expect(r.headlamp.right.position.x).toBeGreaterThan(2);
    expect(r.headlamp.left.position.y).toBeCloseTo(1.7 + HEADLAMP_BEAM.browUp, 4);
    expect(r.headlamp.right.position.y).toBeCloseTo(1.7 + HEADLAMP_BEAM.browUp, 4);

    const dirL = r.headlamp.left.target.position.clone().sub(r.headlamp.left.position).normalize();
    const dirR = r.headlamp.right.target.position.clone().sub(r.headlamp.right.position).normalize();
    expect(dirL.x).toBeCloseTo(-Math.sin(HEADLAMP_BEAM.splay), 4);
    expect(dirR.x).toBeCloseTo(Math.sin(HEADLAMP_BEAM.splay), 4);
    expect(dirL.z).toBeCloseTo(-Math.cos(HEADLAMP_BEAM.splay), 4);
    expect(dirR.z).toBeCloseTo(-Math.cos(HEADLAMP_BEAM.splay), 4);

    // Total horizontal half-angle (splay + cone) is much wider than the weapon light's 0.4 rad circle.
    expect(HEADLAMP_BEAM.splay + HEADLAMP_BEAM.cone).toBeGreaterThan(FRIEND_TORCH.cone * 2.5);
    expect(HEADLAMP_BEAM.range).toBeGreaterThan(FRIEND_TORCH.range);

    // Straight up pitch (forward parallel to world UP) must not produce NaN.
    r.player.forward.set(0, 1, 0);
    r.player.yaw = 0.5;
    r.frame();
    for (const light of r.headlamp.lights) {
      expect(Number.isFinite(light.position.x)).toBe(true);
      expect(Number.isFinite(light.target.position.x)).toBe(true);
      expect(Number.isFinite(light.target.position.y)).toBe(true);
      expect(Number.isFinite(light.target.position.z)).toBe(true);
    }
  });

  it('widens a co-op teammate spotlight from their brow regardless of held weapon', () => {
    const shooter: Shooter = {
      eye: new THREE.Vector3(1, 1.6, 2),
      forward: new THREE.Vector3(0, 0, -1),
      velocity: new THREE.Vector3(),
      muzzle: out => out.set(1.2, 1.4, 1.5),
      gesture: vi.fn(),
      seat: 1,
    };
    const ctx = {
      time: { dt: 1 / 60, elapsed: 0 },
      render: { scene: new THREE.Scene(), lights: { flash: vi.fn() } },
      audio: { play: vi.fn(), loop: vi.fn() },
      fx: {},
    } as unknown as Ctx;
    const watcher = new Watcher(ctx, shooter);
    const torch = new THREE.SpotLight(FRIEND_TORCH.color, 0, FRIEND_TORCH.range, FRIEND_TORCH.cone, FRIEND_TORCH.soft, FRIEND_TORCH.decay);
    watcher.torch = torch;
    const idle = { stim: false, laser: false, charge: false, ball: false };

    // Holding a rocket launcher with no weapon light: dark when headlamp is off.
    watcher.hold('rocket', []);
    watcher.doing(idle, 1 / 60);
    expect(torch.intensity).toBe(0);

    // Teammate turns Headlamp on: wide headlight flood shines from brow.
    watcher.headlamp = true;
    watcher.doing(idle, 1 / 60);
    expect(torch.intensity).toBe(FRIEND_HEADLAMP.candela);
    expect(torch.angle).toBeCloseTo(FRIEND_HEADLAMP.cone, 5);
    expect(torch.distance).toBe(FRIEND_HEADLAMP.range);
    expect(torch.position.x).toBeCloseTo(1, 4);
    expect(torch.position.y).toBeCloseTo(1.66, 4);

    // Turn headlamp off -> goes dark again.
    watcher.headlamp = false;
    watcher.doing(idle, 1 / 60);
    expect(torch.intensity).toBe(0);
  });
});

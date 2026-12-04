/** The Trommel's three new mods: ammo backpack, overdrive motor, and anti-aircraft spiderweb sight. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { modWares, weaponWares } from '../contracts/shop/data';
import type { Ctx } from '../core/contracts';
import type { ModId } from '../core/gameplay';
import { MOVE } from '../player/tuning';
import { makeCtx } from '../sandbox/harness';
import { HudState } from '../ui/state';
import { spinupOffset } from '../audio/minigun';
import { ADS_ZOOM } from './adsZoom';
import { TUNING, WEAPONS } from './data';
import { Handling } from './handling';
import { MOD_ORDER, MODS, moddedDef } from './mods';
import { makeRange, type Range } from './testkit';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { trommelDef } from './viewmodels/models/trommel';
import { dressModel } from './viewmodels/rest';
import { REMOTE_MODS } from './watch';

const NEW_TROMMEL_MODS: readonly ModId[] = ['trommelPack', 'trommelMotor', 'trommelSight'];
const ALL_TROMMEL_MODS: readonly ModId[] = ['trommel12', 'trommelPack', 'trommelMotor', 'trommelSight'];

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.weapons.give('buzzsaw');
  r.weapons.switchTo('buzzsaw');
  r.run(0.7);
});

function fit(...ids: ModId[]): void {
  for (const id of ids) {
    r.weapons.grantMod(id);
    expect(r.weapons.fitMod(id, true)).toBe(true);
  }
}

/** Measures elapsed time from pressing fire to the first `weapon:fired` event on the Trommel. */
function measureSpinUp(): number {
  let first = -1;
  const start = r.ctx.time.elapsed;
  const off = r.ctx.events.on('weapon:fired', e => {
    if (e.weapon === 'buzzsaw' && first < 0) first = r.ctx.time.elapsed - start;
  });
  r.input.simulate('fire', true);
  r.run(1.2);
  r.input.simulate('fire', false);
  off();
  return first;
}

/** Measures the horizontal speed cap Weapons.applyHandling imposes on a player moving at full run speed. */
function measureClampedSpeedRatio(): number {
  r.player.velocity.set(0, 0, -MOVE.runSpeed);
  r.run(0.05);
  return Math.hypot(r.player.velocity.x, r.player.velocity.z) / MOVE.runSpeed;
}

describe('Trommel mods', () => {
  describe('Ammo backpack (trommelPack)', () => {
    it('folds the magazine into reserve with nothing lost and raises the reserve cap by one magazine', () => {
      const before = r.weapons.ammo('buzzsaw');
      const totalBefore = before.mag + before.reserve;
      expect(before.mag).toBe(WEAPONS.buzzsaw.magSize);
      expect(before.reserve).toBe(WEAPONS.buzzsaw.reserve);

      fit('trommelPack');
      const after = r.weapons.ammo('buzzsaw');
      const packDef = moddedDef('buzzsaw', r.weapons.fitted);
      expect(after.mag).toBe(0);
      expect(after.reserve).toBe(totalBefore);
      expect(packDef.packFed).toBe(true);
      expect(packDef.maxReserve).toBe(WEAPONS.buzzsaw.maxReserve + WEAPONS.buzzsaw.magSize);

      // Unfitting restores a full magazine back out of the reserve with zero rounds lost.
      expect(r.weapons.fitMod('trommelPack', false)).toBe(false);
      const restored = r.weapons.ammo('buzzsaw');
      expect(restored.mag).toBe(WEAPONS.buzzsaw.magSize);
      expect(restored.mag + restored.reserve).toBe(totalBefore);
    });

    it('feeds continuously past a full magazine without reloading, ignores R, and emits weapon:empty at zero', () => {
      fit('trommelPack');
      let fired = 0;
      let reloads = 0;
      let empties = 0;
      const offFire = r.ctx.events.on('weapon:fired', e => { if (e.weapon === 'buzzsaw') fired++; });
      const offReload = r.ctx.events.on('weapon:reload', () => { reloads++; });
      const offEmpty = r.ctx.events.on('weapon:empty', e => { if (e.weapon === 'buzzsaw') empties++; });

      // Manual reload key does nothing while belt-fed.
      r.tap('reload');
      r.run(0.2);
      expect(r.weapons.reloading).toBe(false);
      expect(reloads).toBe(0);

      // Hold fire for 6.5 s (~0.56 s to fire threshold + ~5.9 s * 25 rps ≈ 147 rounds > 120 magSize).
      r.input.simulate('fire', true);
      r.run(6.5);
      r.input.simulate('fire', false);
      expect(fired).toBeGreaterThan(WEAPONS.buzzsaw.magSize + 15);
      expect(reloads).toBe(0);
      expect(r.weapons.reloading).toBe(false);
      expect(r.weapons.ammo('buzzsaw').reserve).toBe(360 - fired);

      // Keep firing straight through the entire remaining pack down to 0 and confirm weapon:empty fires dry.
      r.input.simulate('fire', true);
      r.run(11.0);
      r.input.simulate('fire', false);
      expect(fired).toBe(360);
      expect(reloads).toBe(0);
      expect(r.weapons.ammo('buzzsaw').reserve).toBe(0);
      expect(empties).toBeGreaterThan(0);

      offFire();
      offReload();
      offEmpty();
    });

    it('reports packFed on HudState only while the backpack is fitted', () => {
      const hudCtx = makeCtx({
        weapons: r.weapons,
        enemies: r.enemies,
        player: {
          health: 100, maxHealth: 100, armor: 0, maxArmor: 100, alive: true, grounded: true,
          stamina: 1, dashCooldown: 0, dashCharges: 2, maxDashCharges: 2, slideActive: false,
          speed: 0, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
        } as unknown as Ctx['player'],
        progression: { score: 0, kills: 0, highScore: 0, combo: 0, comboTimer: 0, multiplier: 1, activePerks: [], callins: [], targeting: null } as unknown as Ctx['progression'],
        waves: { wave: 1, phase: 'combat', remaining: 0, nextWaveIn: 0 } as unknown as Ctx['waves'],
      });
      const hud = new HudState();
      hud.read(hudCtx);
      expect(hud.packFed).toBe(false);

      fit('trommelPack');
      hud.read(hudCtx);
      expect(hud.packFed).toBe(true);
      expect(hud.bottomless).toBe(false);
      expect(hud.reserve).toBe(360);
    });

    it('slows movement by 8% only while the Trommel is in hand, stacking on spin, fire, and ADS caps', () => {
      // Exact cap math in Handling.cap():
      const h = new Handling();
      const stockDef = moddedDef('buzzsaw', new Set());
      const packDef = moddedDef('buzzsaw', new Set(['trommelPack']));
      expect(h.cap(1 / 60, stockDef, 0)).toBe(1);
      expect(h.cap(1 / 60, packDef, 0)).toBeCloseTo(0.92, 5);
      expect(h.cap(1 / 60, packDef, 1)).toBeCloseTo(TUNING.buzzsaw.moveSpeed * 0.92, 5);
      for (let i = 0; i < 20; i++) { h.shot(); h.cap(1 / 60, packDef, 1); }
      expect(h.cap(1 / 60, packDef, 1)).toBeCloseTo(WEAPONS.buzzsaw.slow! * 0.92, 5);

      // Live Weapons.applyHandling() clamping on the player:
      // Stock Trommel idle: no carry slowdown.
      expect(measureClampedSpeedRatio()).toBeCloseTo(1, 2);

      // With backpack fitted: ~0.92 idle carry speed.
      fit('trommelPack');
      const packIdle = measureClampedSpeedRatio();
      expect(packIdle).toBeLessThan(0.93);
      expect(packIdle).toBeGreaterThan(0.84);

      // Spinning barrels (RMB held): slower than idle carry (~0.736).
      r.input.simulate('aim', true);
      r.run(0.8);
      const packSpin = measureClampedSpeedRatio();
      expect(packSpin).toBeLessThan(packIdle - 0.12);
      expect(packSpin).toBeGreaterThan(0.65);

      // Firing at full spin: slower still (~0.46).
      r.input.simulate('aim', false);
      r.input.simulate('fire', true);
      r.run(1.0);
      const packFire = measureClampedSpeedRatio();
      expect(packFire).toBeLessThan(packSpin - 0.18);
      expect(packFire).toBeGreaterThan(0.38);
      r.input.simulate('fire', false);
      r.run(1.2);

      // ADS with Spiderweb sight + backpack: 0.45 * 0.92 (~0.414), slower than ADS without pack (~0.45).
      fit('trommelSight');
      r.input.simulate('aim', true);
      r.run(0.5);
      const packAds = measureClampedSpeedRatio();
      r.weapons.fitMod('trommelPack', false);
      r.run(0.1);
      const stockAds = measureClampedSpeedRatio();
      expect(packAds).toBeLessThan(stockAds - 0.02);
      r.input.simulate('aim', false);
      r.run(0.5);

      // Re-fit backpack and switch away to another gun: carry slowdown disappears completely while Trommel is holstered.
      fit('trommelPack');
      r.weapons.give('smg');
      r.weapons.switchTo('smg');
      r.run(0.6);
      expect(r.weapons.current).toBe('smg');
      expect(measureClampedSpeedRatio()).toBeCloseTo(1, 2);

      // Switching back to the Trommel re-applies the 8% carry slowdown.
      r.weapons.switchTo('buzzsaw');
      r.run(0.7);
      expect(measureClampedSpeedRatio()).toBeLessThan(0.93);
    });
  });

  describe('Overdrive motor (trommelMotor)', () => {
    it('raises fire rate from 25 to 32 rounds/s and cuts spin-up from 0.7 s to 0.45 s without mutating global tuning', () => {
      const stockDef = moddedDef('buzzsaw', new Set());
      const motorDef = moddedDef('buzzsaw', new Set(['trommelMotor']));
      expect(1 / stockDef.interval).toBeCloseTo(25, 4);
      expect(1 / motorDef.interval).toBeCloseTo(32, 4);
      expect(motorDef.spin?.spinUp).toBeCloseTo(0.45, 5);
      // Global tuning constant stays untouched (per-gun override only).
      expect(TUNING.buzzsaw.spinUp).toBe(0.7);

      // Measure real time to first shot (at fireAt = 0.8: stock ~0.56 s, overdrive ~0.36 s).
      r.weapons.modifiers.bottomlessMag = true;
      const stockSpin = measureSpinUp();
      r.run(1.2); // spin back down to 0
      fit('trommelMotor');
      const motorSpin = measureSpinUp();
      expect(stockSpin).toBeCloseTo(TUNING.buzzsaw.spinUp * TUNING.buzzsaw.fireAt, 1);
      expect(motorSpin).toBeCloseTo(0.45 * TUNING.buzzsaw.fireAt, 1);
      expect(motorSpin).toBeLessThan(stockSpin - 0.16);

      // Measure real fire rate at full spin over 1 second: ~32 rps vs ~25 rps.
      let motorShots = 0;
      const offMotor = r.ctx.events.on('weapon:fired', () => { motorShots++; });
      r.input.simulate('fire', true);
      r.run(0.7);
      motorShots = 0;
      r.run(1.0);
      r.input.simulate('fire', false);
      offMotor();
      expect(motorShots).toBeGreaterThanOrEqual(30);
      expect(motorShots).toBeLessThanOrEqual(34);
    });

    it('plays spin-up, spin-loop, and spin-down higher and offsets spin-up to fit 0.45 s without pitching rounds', () => {
      expect(spinupOffset(0.7, 0.7, 1)).toBe(0);
      const wantOffset = spinupOffset(0.45, 0.7, 1.22);
      expect(wantOffset).toBeGreaterThan(0.15);
      expect(wantOffset).toBeLessThan(0.25);

      const plays: { id: string; pitch?: number; offset?: number }[] = [];
      const loopPitches: number[] = [];
      const origPlay = r.ctx.audio.play;
      const origLoop = r.ctx.audio.startLoop;
      r.ctx.audio.play = ((id: string, opts?: { pitch?: number; offset?: number }) => {
        plays.push({ id, pitch: opts?.pitch, offset: opts?.offset });
      }) as typeof r.ctx.audio.play;
      r.ctx.audio.startLoop = ((id: string) => ({
        alive: true,
        setVolume() {},
        setPitch(p: number) { if (id === 'minigun_spin_loop') loopPitches.push(p); },
        setPosition() {},
        stop() {},
      })) as typeof r.ctx.audio.startLoop;

      try {
        fit('trommelMotor');
        r.input.simulate('fire', true);
        r.run(0.7);
        r.input.simulate('fire', false);
        r.run(0.3);

        const spinup = plays.find(p => p.id === 'minigun_spinup');
        expect(spinup).toBeDefined();
        expect(spinup!.pitch).toBeCloseTo(1.22, 4);
        expect(spinup!.offset).toBeCloseTo(wantOffset, 4);

        const maxLoopPitch = Math.max(...loopPitches);
        expect(maxLoopPitch).toBeCloseTo(1.22, 3);

        const spindown = plays.find(p => p.id === 'minigun_spindown');
        expect(spindown).toBeDefined();
        expect(spindown!.pitch).toBeCloseTo(1.22, 4);

        // Gunshots stay at base pitch (1 ± 3% jitter), not pitched up by the motor.
        const shots = plays.filter(p => p.id === 'trommel_shot');
        expect(shots.length).toBeGreaterThan(0);
        for (const s of shots) {
          expect(s.pitch ?? 1).toBeLessThan(1.06);
          expect(s.pitch ?? 1).toBeGreaterThan(0.94);
        }
      } finally {
        r.ctx.audio.play = origPlay;
        r.ctx.audio.startLoop = origLoop;
      }
    });
  });

  describe('Spiderweb sight (trommelSight)', () => {
    it('gives the Trommel ADS, spins barrels while aiming (hold and toggle), preserves focus zoom, and leaves spread untouched', () => {
      // Stock Trommel has no ADS; RMB spins barrels without raising sights.
      expect(WEAPONS.buzzsaw.ads).toBeUndefined();
      expect(WEAPONS.buzzsaw.spread).toBe(0.012);
      r.input.simulate('aim', true);
      r.run(0.5);
      expect(r.weapons.aim).toBe(0);
      expect(r.weapons.charge).toBeGreaterThan(0.5);
      r.input.simulate('aim', false);
      r.run(1.2);

      // Fit spiderweb sight: spread unchanged, ADS enabled.
      fit('trommelSight');
      const sightDef = moddedDef('buzzsaw', r.weapons.fitted);
      expect(sightDef.spread).toBe(WEAPONS.buzzsaw.spread);
      expect(sightDef.ads).toEqual({ zoom: 0.3, time: 0.28 });

      const setAim = vi.fn();
      r.ctx.camera.setAim = setAim;

      // Hold-ADS: holding aim raises sight AND spins barrels up simultaneously.
      r.weapons.aimHold = true;
      r.input.simulate('aim', true);
      r.run(0.75);
      expect(r.weapons.aim).toBeGreaterThan(0.95);
      expect(r.weapons.charge).toBeGreaterThan(0.95);

      // Shift (dash) focus zoom works unchanged while aiming through the spiderweb sight.
      r.input.simulate('dash', true);
      r.run(0.3);
      expect(r.weapons.adsZoom.on).toBe(true);
      expect(setAim.mock.lastCall![2]).toBeCloseTo(ADS_ZOOM.factor, 6);
      r.input.simulate('dash', false);
      r.input.simulate('aim', false);
      r.run(1.2);
      expect(r.weapons.aim).toBeLessThan(0.05);
      expect(r.weapons.charge).toBeLessThan(0.1);

      // Toggle-ADS mode: a single tap locks ADS on AND keeps barrels spun up; unfitting cleanly drops both.
      r.weapons.aimHold = false;
      r.tap('aim');
      r.run(0.8);
      expect(r.weapons.aimHeld).toBe(true);
      expect(r.weapons.aim).toBeGreaterThan(0.95);
      expect(r.weapons.charge).toBeGreaterThan(0.95);

      expect(r.weapons.fitMod('trommelSight', false)).toBe(false);
      r.run(1.2);
      expect(r.weapons.aimHeld).toBe(false);
      expect(r.weapons.aim).toBeLessThan(0.05);
      expect(r.weapons.charge).toBeLessThan(0.1);
    });
  });

  describe('Stacking, shop locks, lab order, co-op table, and viewmodel parts', () => {
    it('stacks all four Trommel mods together with no slot conflict and preserves stock spread', () => {
      fit(...ALL_TROMMEL_MODS);
      for (const id of ALL_TROMMEL_MODS) expect(r.weapons.fitted.has(id)).toBe(true);

      const d = moddedDef('buzzsaw', r.weapons.fitted);
      expect(d.damage).toBe(WEAPONS.piledriver.damage);
      expect(d.penetration).toBe(WEAPONS.piledriver.penetration);
      expect(d.packFed).toBe(true);
      expect(d.carrySpeed).toBe(0.92);
      expect(1 / d.interval).toBeCloseTo(32, 4);
      expect(d.spin?.spinUp).toBeCloseTo(0.45, 5);
      expect(d.ads).toEqual({ zoom: 0.3, time: 0.28 });
      expect(d.spread).toBe(WEAPONS.buzzsaw.spread);
    });

    it('registers all three mods in shop (< wave 10 in Endless Humans), MOD_ORDER, and co-op REMOTE_MODS', () => {
      const weapons = weaponWares('outpost');
      const mods = modWares('outpost');
      const trommelWave = weapons.buzzsaw!.wave;
      for (const id of NEW_TROMMEL_MODS) {
        expect(MODS[id].weapon).toBe('buzzsaw');
        expect(MOD_ORDER).toContain(id);
        expect(REMOTE_MODS[id]).toBeTruthy();
        const ware = mods[id];
        expect(ware.price).toBeGreaterThan(0);
        expect(ware.lore.length).toBeGreaterThan(20);
        expect(ware.wave).toBeGreaterThanOrEqual(trommelWave);
        expect(ware.wave).toBeLessThan(10);
      }
    });

    it('swaps viewmodel and studio parts cleanly for every Trommel mod and keeps sightline level', () => {
      const prevDoc = globalThis.document;
      const fakeCtx = new Proxy({}, { get: () => () => {} });
      (globalThis as unknown as { document: unknown }).document = {
        createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx }),
      };
      try {
        const mat = new THREE.MeshStandardMaterial();
        const mats = {
          hard: mat, glass: mat, decal: mat,
          decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
          screen: () => mat,
          glow(color: number) { return new THREE.MeshBasicMaterial({ color }); },
        } as unknown as VmMaterials;
        const def = trommelDef(new Kit(mats));
        const m = def.model;
        const vis = (name: string) => m.parts[name]?.visible;

        // Stock Trommel
        dressModel(m.root, def, new Set());
        expect(vis('barrels')).toBe(true);
        expect(vis('can')).toBe(true);
        expect(vis('chute')).toBe(true);
        expect(vis('stockMotor')).toBe(true);
        expect(vis('packFeed')).toBe(false);
        expect(vis('packDrum')).toBe(false);
        expect(vis('overdriveMotor')).toBe(false);
        expect(vis('spiderSight')).toBe(false);

        // Ammo backpack in studio shows belt AND backpack drum, hides side can & chute
        dressModel(m.root, def, new Set(['trommelPack']));
        expect(vis('packFeed')).toBe(true);
        expect(vis('packDrum')).toBe(true);
        expect(vis('can')).toBe(false);
        expect(vis('chute')).toBe(false);
        expect(def.mods?.trommelPack?.studioOnly).toBe('packDrum');

        // Overdrive motor swaps stock motor and boosts visual spin scale
        dressModel(m.root, def, new Set(['trommelMotor']));
        expect(vis('overdriveMotor')).toBe(true);
        expect(vis('stockMotor')).toBe(false);
        expect(def.mods?.trommelMotor?.spinScale).toBeGreaterThan(1.2);

        // Spiderweb sight shows rings and aligns front and rear sight centres horizontally & vertically
        dressModel(m.root, def, new Set(['trommelSight']));
        expect(vis('spiderSight')).toBe(true);
        const sight = def.mods?.trommelSight;
        expect(sight?.sight?.[0]).toBe(0);
        expect(sight?.rear?.[0]).toBe(0);
        expect(sight?.sight?.[1]).toBe(sight?.rear?.[1]);
        expect(sight!.sight![2]).toBeLessThan(sight!.rear![2]);

        // All four mods stacked simultaneously
        dressModel(m.root, def, new Set(ALL_TROMMEL_MODS));
        expect(vis('rechamber')).toBe(true);
        expect(vis('barrels')).toBe(false);
        expect(vis('packFeed')).toBe(true);
        expect(vis('packDrum')).toBe(true);
        expect(vis('can')).toBe(false);
        expect(vis('chute')).toBe(false);
        expect(vis('overdriveMotor')).toBe(true);
        expect(vis('stockMotor')).toBe(false);
        expect(vis('spiderSight')).toBe(true);
      } finally {
        (globalThis as unknown as { document: unknown }).document = prevDoc;
      }
    });
  });
});

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { DynamicLights } from '../../core/contracts';
import { SUMP_MAPS } from './ids';
import {
  DEFAULT_LAMP_SNAP_CADENCE,
  KILN_FIRE_COLOR,
  SUMP_DARKNESS_PRESETS,
  SUMP_MAP_DEPTH_BOUNDS,
  SumpDepthDarkController,
  TALLOW_LAMP_IDS,
  computeFlicker40Factor,
  type SumpDarknessGrade,
} from './depthDark';

function createMockDynamicLights() {
  const flash = vi.fn();
  const setFixtureEnabled = vi.fn();
  const setFixtureIntensity = vi.fn();
  const lights: DynamicLights = {
    flash,
    setFixtureEnabled,
    setFixtureIntensity,
  };
  return { lights, flash, setFixtureEnabled, setFixtureIntensity };
}

describe('campaign/sump/depthDark', () => {
  it('defines monotonically deepening presets for all 4 darkness grades and depth bounds for all 4 Sump maps', () => {
    const order: SumpDarknessGrade[] = ['surface', 'dim', 'deep', 'pitch'];
    for (let i = 0; i < order.length - 1; i++) {
      const a = SUMP_DARKNESS_PRESETS[order[i]!];
      const b = SUMP_DARKNESS_PRESETS[order[i + 1]!];
      expect(a.ambientScale).toBeGreaterThan(b.ambientScale);
      expect(a.exposureScale).toBeGreaterThan(b.exposureScale);
      expect(a.fogNear).toBeGreaterThan(b.fogNear);
      expect(a.fogFar).toBeGreaterThan(b.fogFar);
      expect(a.fogDensity).toBeLessThan(b.fogDensity);
      expect(a.helmetLampRange).toBeGreaterThan(0);
      expect(a.helmetLampAngle).toBeGreaterThan(0);
    }

    expect(SUMP_DARKNESS_PRESETS.surface.helmetLampDefault).toBe(false);
    expect(SUMP_DARKNESS_PRESETS.dim.helmetLampDefault).toBe(false);
    expect(SUMP_DARKNESS_PRESETS.deep.helmetLampDefault).toBe(true);
    expect(SUMP_DARKNESS_PRESETS.pitch.helmetLampDefault).toBe(true);
    expect(SUMP_DARKNESS_PRESETS.pitch.ambientScale).toBeLessThanOrEqual(0.05);

    for (const mapId of Object.values(SUMP_MAPS)) {
      const bounds = SUMP_MAP_DEPTH_BOUNDS[mapId];
      expect(bounds.bottomY).toBeLessThan(0);
      expect(bounds.fellOutY).toBeLessThan(bounds.bottomY);
    }
  });

  it('smoothly interpolates ambient, fog, and exposure multipliers and updates scene/renderer targets', () => {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x112233, 20, 200);
    const ambient = new THREE.AmbientLight(0xffffff, 2.0);
    scene.add(ambient);
    const ambientFloor = new THREE.Vector3(0.05, 0.065, 0.09);
    const fogSettings = { density: 0.007, maxDistance: 220 };
    const exposures: number[] = [];
    const ambients: number[] = [];

    const ctrl = new SumpDepthDarkController({
      scene,
      ambientLights: [ambient],
      ambientFloor,
      fogSettings,
      onExposureChange: v => exposures.push(v),
      onAmbientChange: v => ambients.push(v),
      initialGrade: 'surface',
      transitionSeconds: 1.0,
    });

    expect(ctrl.getState().ambientScale).toBeCloseTo(1.0);
    expect(ambient.intensity).toBeCloseTo(2.0);

    // Begin smooth transition to 'pitch'
    ctrl.setDarkness('pitch', false);
    expect(ctrl.getState().targetGrade).toBe('pitch');
    // Immediately after trigger (before stepping), values are still at origin
    expect(ctrl.getState().ambientScale).toBeCloseTo(1.0);

    // Mid-transition at t = 0.5 s
    ctrl.update(0.5);
    const mid = ctrl.getState();
    expect(mid.ambientScale).toBeLessThan(SUMP_DARKNESS_PRESETS.surface.ambientScale);
    expect(mid.ambientScale).toBeGreaterThan(SUMP_DARKNESS_PRESETS.pitch.ambientScale);
    expect(mid.fogFar).toBeLessThan(SUMP_DARKNESS_PRESETS.surface.fogFar);
    expect(mid.fogFar).toBeGreaterThan(SUMP_DARKNESS_PRESETS.pitch.fogFar);
    expect(mid.fogDensity).toBeGreaterThan(SUMP_DARKNESS_PRESETS.surface.fogDensity);
    expect(mid.fogDensity).toBeLessThan(SUMP_DARKNESS_PRESETS.pitch.fogDensity);

    // Complete transition
    ctrl.update(0.6);
    const end = ctrl.getState();
    expect(end.ambientScale).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.ambientScale, 5);
    expect(end.exposureScale).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.exposureScale, 5);
    expect(end.fogNear).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogNear, 5);
    expect(end.fogFar).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogFar, 5);
    expect(end.fogDensity).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogDensity, 5);

    // Scene outputs updated accurately
    expect((scene.fog as THREE.Fog).near).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogNear, 5);
    expect((scene.fog as THREE.Fog).far).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogFar, 5);
    expect(fogSettings.density).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogDensity, 5);
    expect(fogSettings.maxDistance).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.fogFar, 5);
    expect(ambient.intensity).toBeCloseTo(2.0 * SUMP_DARKNESS_PRESETS.pitch.ambientScale, 5);
    expect(ambientFloor.x).toBeCloseTo(0.05 * SUMP_DARKNESS_PRESETS.pitch.ambientScale, 5);
    expect(exposures.at(-1)).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.exposureScale, 5);
    expect(ambients.at(-1)).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.ambientScale, 5);

    // Instant snap works with FogExp2 as well
    scene.fog = new THREE.FogExp2(0x000000, 0.01);
    ctrl.setDarkness('dim', true);
    expect(ctrl.getState().ambientScale).toBeCloseTo(SUMP_DARKNESS_PRESETS.dim.ambientScale, 5);
    expect((scene.fog as THREE.FogExp2).density).toBeCloseTo(SUMP_DARKNESS_PRESETS.dim.fogDensity, 5);
  });

  it('auto-engages Helmet Lamp in deep/pitch, aims SpotLight + pool beam, and supports toggle & Section 14 flicker_40 mode', () => {
    const scene = new THREE.Scene();
    const { lights, flash } = createMockDynamicLights();
    const ctrl = new SumpDepthDarkController({
      scene,
      dynamicLights: lights,
      initialGrade: 'surface',
    });

    // Surface: helmet lamp starts off
    expect(ctrl.getState().helmetLampMode).toBe('off');
    // Off is intensity 0. The light count must never change, or every lit shader is rebuilt mid-mission.
    expect(ctrl.helmetLamp.visible).toBe(true);
    expect(ctrl.helmetLamp.intensity).toBe(0);

    // Entering 'deep' auto-engages helmet lamp
    ctrl.setDarkness('deep', true);
    expect(ctrl.getState().helmetLampMode).toBe('normal');
    expect(ctrl.helmetLamp.visible).toBe(true);
    expect(ctrl.helmetLamp.intensity).toBeCloseTo(SUMP_DARKNESS_PRESETS.deep.helmetLampIntensity, 5);

    // Aim helmet lamp and emit volumetric fill flash
    const origin = new THREE.Vector3(1, 2, 3);
    const forward = new THREE.Vector3(0, 0, -1);
    ctrl.update(0.016, origin, forward);
    expect(ctrl.helmetLamp.position.x).toBeCloseTo(1);
    expect(ctrl.helmetLamp.position.y).toBeCloseTo(2);
    expect(ctrl.helmetLamp.position.z).toBeCloseTo(3);
    expect(ctrl.helmetLampTarget.position.z).toBeLessThan(3);
    expect(flash).toHaveBeenCalledTimes(1);

    // Manual toggle turns lamp off and stays off across darkness transitions
    expect(ctrl.toggleHelmetLamp()).toBe('off');
    expect(ctrl.helmetLamp.visible).toBe(true);
    expect(ctrl.helmetLamp.intensity).toBe(0);
    ctrl.setDarkness('pitch', true);
    expect(ctrl.getState().helmetLampMode).toBe('off');

    // Clearing manual override restores auto-engage
    ctrl.clearManualLampOverride();
    ctrl.setDarkness('pitch', true);
    expect(ctrl.getState().helmetLampMode).toBe('normal');
    const normalIntensity = ctrl.helmetLamp.intensity;
    expect(normalIntensity).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.helmetLampIntensity, 5);

    // Section 14 damaged 40% flicker mode
    ctrl.setHelmetLampMode('flicker_40');
    const samples: number[] = [];
    for (let i = 0; i < 180; i++) {
      ctrl.update(1 / 60);
      samples.push(ctrl.helmetLamp.intensity);
    }
    const min = Math.min(...samples);
    const max = Math.max(...samples);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;

    expect(max).toBeGreaterThan(min); // genuinely flickers
    expect(max).toBeLessThanOrEqual(normalIntensity * 0.55); // never recovers to full brightness
    expect(min).toBeGreaterThan(0); // never permanently dead
    expect(mean / normalIntensity).toBeGreaterThan(0.28);
    expect(mean / normalIntensity).toBeLessThan(0.46);

    // Pure helper sanity
    expect(computeFlicker40Factor(Number.NaN)).toBe(0.4);
  });

  it('executes 8-lamp sequential blackout (tallow_lamp_1..8) at 0.55 s cadence and drops to pitch when lamp 8 dies', () => {
    const { lights, setFixtureEnabled } = createMockDynamicLights();
    const ctrl = new SumpDepthDarkController({
      dynamicLights: lights,
      initialGrade: 'deep',
      transitionSeconds: 0.4,
    });

    const snapped: Array<{ index: number; id: string; remaining: number }> = [];
    const onComplete = vi.fn();
    const fixtureIds = [101, 102, 103, 104, 105, 106, 107, 108];

    ctrl.triggerLampSnapOff({
      fixtureIds,
      completeHelmetMode: 'flicker_40',
      onLampOff: (index, id, remaining) => {
        snapped.push({ index, id, remaining });
      },
      onComplete,
    });

    // Lamp 1 (index 0) snaps off immediately on trigger
    expect(snapped).toHaveLength(1);
    expect(snapped[0]).toEqual({ index: 0, id: TALLOW_LAMP_IDS[0], remaining: 7 });
    expect(setFixtureEnabled).toHaveBeenCalledWith(101, false);
    expect(ctrl.getState().targetGrade).toBe('deep');
    expect(ctrl.getState().blackoutActive).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();

    // Advance 0.54 s -> still only 1 lamp off
    ctrl.update(DEFAULT_LAMP_SNAP_CADENCE - 0.01);
    expect(snapped).toHaveLength(1);

    // Advance 0.02 s -> lamp 2 snaps off
    ctrl.update(0.02);
    expect(snapped).toHaveLength(2);
    expect(snapped[1]).toEqual({ index: 1, id: TALLOW_LAMP_IDS[1], remaining: 6 });

    // Advance 5 more cadences (lamps 3..7 off) -> STILL not pitch until lamp 8 dies!
    for (let i = 0; i < 5; i++) {
      ctrl.update(DEFAULT_LAMP_SNAP_CADENCE);
    }
    expect(snapped).toHaveLength(7);
    expect(ctrl.getState().targetGrade).toBe('deep');
    expect(onComplete).not.toHaveBeenCalled();

    // Final cadence -> lamp 8 (index 7) snaps off -> automatically drops darkness to 'pitch' + flicker_40!
    ctrl.update(DEFAULT_LAMP_SNAP_CADENCE);
    expect(snapped).toHaveLength(8);
    expect(snapped[7]).toEqual({ index: 7, id: TALLOW_LAMP_IDS[7], remaining: 0 });
    expect(setFixtureEnabled).toHaveBeenCalledTimes(8);
    expect(setFixtureEnabled).toHaveBeenLastCalledWith(108, false);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().blackoutActive).toBe(false);
    expect(ctrl.getState().blackoutCompleted).toBe(true);
    expect(ctrl.getState().targetGrade).toBe('pitch');
    expect(ctrl.getState().helmetLampMode).toBe('flicker_40');

    // Step past transitionSeconds so pitch darkness settles while preserving flicker_40
    ctrl.update(0.5);
    expect(ctrl.getState().ambientScale).toBeCloseTo(SUMP_DARKNESS_PRESETS.pitch.ambientScale, 5);
    expect(ctrl.getState().helmetLampMode).toBe('flicker_40');
  });

  it('supports callback overload, custom cadence, reverse order, and large dt catch-up in triggerLampSnapOff', () => {
    const ctrl = new SumpDepthDarkController({ initialGrade: 'dim' });
    const indices: number[] = [];

    // Callback-first overload with custom 0.25 s cadence
    ctrl.triggerLampSnapOff(idx => indices.push(idx), 0.25);
    expect(indices).toEqual([0]);

    // Single large dt catches up all remaining 7 lamps in exact order without skipping
    ctrl.update(5.0);
    expect(indices).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(ctrl.getState().targetGrade).toBe('pitch');

    // Reverse order with immediateFirst: false
    const rev: number[] = [];
    ctrl.setDarkness('deep', true);
    ctrl.triggerLampSnapOff({
      order: 'reverse',
      cadenceSeconds: 0.2,
      immediateFirst: false,
      onLampOff: idx => rev.push(idx),
    });
    expect(rev).toEqual([]);
    ctrl.update(0.2);
    expect(rev).toEqual([7]);
    ctrl.update(1.4);
    expect(rev).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(ctrl.getState().targetGrade).toBe('pitch');
  });

  it('supports temporary Kiln firelight pulses that cut cleanly through pitch darkness and decay cleanly', () => {
    const scene = new THREE.Scene();
    const { lights, flash } = createMockDynamicLights();
    const ctrl = new SumpDepthDarkController({
      scene,
      dynamicLights: lights,
      initialGrade: 'pitch',
    });

    const basePitchExposure = ctrl.getState().effectiveExposureScale;
    expect(ctrl.fireLight.visible).toBe(true);
    expect(ctrl.fireLight.intensity).toBe(0);

    const flamePos = new THREE.Vector3(4, 1.2, -9);
    ctrl.pulseFireLight(flamePos, 80, 0.8, 18);

    expect(flash).toHaveBeenCalledWith(flamePos, KILN_FIRE_COLOR, 80, 18, 0.8);
    expect(ctrl.fireLight.visible).toBe(true);
    expect(ctrl.fireLight.intensity).toBeGreaterThan(50);
    expect(ctrl.fireLight.position.distanceTo(flamePos)).toBeCloseTo(0);
    expect(ctrl.getState().activeFireLightCount).toBe(1);
    expect(ctrl.getState().effectiveExposureScale).toBeGreaterThan(basePitchExposure);

    // Mid-pulse decay
    ctrl.update(0.4);
    const midIntensity = ctrl.getState().activeFireLightIntensity;
    expect(midIntensity).toBeGreaterThan(0);
    expect(midIntensity).toBeLessThan(80);

    // After duration elapses, firelight turns off cleanly and exposure returns to pitch base
    ctrl.update(0.5);
    expect(ctrl.getState().activeFireLightCount).toBe(0);
    expect(ctrl.getState().activeFireLightIntensity).toBe(0);
    expect(ctrl.fireLight.visible).toBe(true);
    expect(ctrl.fireLight.intensity).toBe(0);
    expect(ctrl.getState().effectiveExposureScale).toBeCloseTo(basePitchExposure, 5);
  });

  it('cleans up cleanly on reset and dispose', () => {
    const scene = new THREE.Scene();
    const ctrl = new SumpDepthDarkController({
      scene,
      initialGrade: 'dim',
    });

    // Helmet lamp, target, and fireLight added to scene
    expect(scene.children).toContain(ctrl.helmetLamp);
    expect(scene.children).toContain(ctrl.helmetLampTarget);
    expect(scene.children).toContain(ctrl.fireLight);

    ctrl.setDarkness('pitch', true);
    ctrl.pulseFireLight(new THREE.Vector3(0, 1, 0), 50, 1.0);
    ctrl.reset();
    expect(ctrl.getState().targetGrade).toBe('dim');
    expect(ctrl.getState().activeFireLightCount).toBe(0);
    expect(ctrl.getState().helmetLampMode).toBe('off');

    ctrl.dispose();
    expect(scene.children).not.toContain(ctrl.helmetLamp);
    expect(scene.children).not.toContain(ctrl.helmetLampTarget);
    expect(scene.children).not.toContain(ctrl.fireLight);
  });
});

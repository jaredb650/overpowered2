import { Gore6 } from '../../core/gore6';
import { DevFlags } from '../../core/devflags';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MaterialLibrary } from '../../core/contracts';
import type { FxCore } from '../core';
import { BLOOD } from '../palette';
import { BLOOD_PUFF_SCALE, bloodChop, bloodHit, bloodJet, bloodMist, bloodPuff, bloodPunch, bloodStab, PUFF } from '../recipes/blood';
import { BloodLayer, crossing, FINE_HALF_MAX, strandShape, type StrandShape } from './blood';
import { makeUniforms } from './shared';

/** Euler steps of the same motion the vertex shader evaluates in closed form. */
function simulate(h: number, hv: number, ha: number, k: number): number {
  const dt = 1e-4;
  let v = hv;
  for (let t = 0; t < 5; t += dt) {
    v += (ha - k * v) * dt;
    h += v * dt;
    if (h <= 0) return t;
  }
  return Infinity;
}

describe('crossing', () => {
  it('lands where the dragged path really lands', () => {
    expect(crossing(1.4, 3, -14, 1.5, 3)).toBeCloseTo(simulate(1.4, 3, -14, 1.5), 2);
    expect(crossing(0.6, 9, -14, 0.6, 3)).toBeCloseTo(simulate(0.6, 9, -14, 0.6), 2);
  });

  it('returns the limit when drag stops the strand short of a wall', () => {
    expect(crossing(8, -6, 0, 2, 1.6)).toBe(1.6);
  });

  it('never reports a landing for a start behind the plane', () => {
    expect(crossing(-0.1, 5, -14, 1, 1.6)).toBe(1.6);
  });
});

describe('the impact puff', () => {
  const layer = () => new BloodLayer(new THREE.Scene(), makeUniforms(), { patch: () => null } as unknown as MaterialLibrary, 512);
  const core = (blood: BloodLayer, now = 1) => ({ blood, bloodNow: now } as unknown as FxCore);
  const at = new THREE.Vector3(0, 1.2, 0);
  const dir = new THREE.Vector3(0, 0, -1);

  it('changes the liquid shader without moving landings or adding records to a burst', () => {
    const before = DevFlags.fluidDrops;
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.72);
    try {
      const capture = (enabled: boolean) => {
        DevFlags.fluidDrops = enabled;
        const b = layer();
        const mat = (b.ring.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
        expect(!!mat.defines?.OP2_FLUID_DROPS).toBe(enabled);
        rng.mockClear();
        const landing = { ...b.begin(1, 0, null, 0.8).add(0, 1.2, 0, 2.5, 1, -4.5, 0.029, 0.05, 0.6) };
        bloodPuff(core(b, 2), at, dir, 1, 1.15, 'shotgun');
        return { landing, count: b.ring.countLive(2.04), rng: rng.mock.calls.length, data: b.ring.data.slice(0, 16 * 24) };
      };
      expect(capture(true)).toEqual(capture(false));
    } finally {
      DevFlags.fluidDrops = before;
      rng.mockRestore();
    }
  });

  it('emits an immediate liquid splash web, billowing mist, splatter plume and fast streaks that expire cleanly', () => {
    const blood = layer();
    bloodPuff(core(blood), at, dir, 0.3);
    // 1 splash web + 1 billowing puff + 5 kinetic streaks + 1 directional mist cone = 8 records.
    expect(blood.ring.countLive(1.02)).toBe(8);
    expect(blood.ring.countLive(1 + (PUFF.life + PUFF.lifeHeavy) * 1.3 + 0.05)).toBe(0);
    const d = blood.ring.data;
    // Record 0 is the liquid splash web (aC.z = -2, negative opacity), born now, standing off the skin toward the gun.
    expect(d[10]).toBeLessThan(-1.5);
    expect(d[11]).toBeLessThan(0);
    expect(d[3]).toBe(1);
    expect(d[2]).toBeGreaterThan(at.z);
    // Record 1 is the billowing mist cloud (aC.z = -1, negative opacity).
    expect(d[16 + 10]).toBe(-1);
    expect(d[16 + 11]).toBeLessThan(0);
  });

  it('uses the same records and random draws with the sheet switch on and off', () => {
    const was = DevFlags.liquidSheets;
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      for (const kind of ['bullet', 'shotgun', 'limb'] as const) {
        const a = layer(), b = layer();
        rng.mockClear();
        DevFlags.liquidSheets = false;
        bloodPuff(core(a, 100), at, dir, 0.6, 1, kind);
        const count = rng.mock.calls.length;
        rng.mockClear();
        DevFlags.liquidSheets = true;
        bloodPuff(core(b, 101), at, dir, 0.6, 1, kind);
        expect(rng.mock.calls).toHaveLength(count);
        expect(a.ring.countLive(100.06)).toBe(b.ring.countLive(101.06));
        expect(a.ring.data[10]).toBe(-2);
        expect(b.ring.data[10]).toBe(kind === 'limb' ? -2 : -3);
      }
    } finally {
      rng.mockRestore();
      DevFlags.liquidSheets = was;
    }
  });

  it.each(['headshot', 'headburst', 'limb'] as const)('keeps %s immediate and delays the far web only up close', kind => {
    const was = Gore6.contact;
    const run = (on: boolean, distance: number) => {
      Gore6.contact = on;
      const b = layer(), f = core(b, 87 + distance);
      Object.assign(f, { ctx: { render: { camera: { position: at.clone().addScaledVector(dir, -distance) } } } });
      const rng = vi.spyOn(Math, 'random').mockReturnValue(0.45);
      try {
        bloodPuff(f, at, dir, 0.7, 1.15, kind);
        return { data: b.ring.data, calls: rng.mock.calls.length, count: b.ring.countLive(f.bloodNow + 0.068), now: f.bloodNow };
      } finally { rng.mockRestore(); }
    };
    try {
      const a = run(false, 2), b = run(true, 2), c = run(true, 11);
      expect(a.calls).toBe(b.calls);
      expect(a.count).toBe(b.count);
      expect(a.data[10]).toBe(-2);
      expect(c.data[10]).toBe(a.data[10]);
      expect(b.data[10]).toBe(-4);
      expect(b.data[3]).toBe(b.now);
      expect(b.data[35]! - b.now).toBeCloseTo(0.022, 4);
      expect(c.data[35]! - c.now).toBeCloseTo(0.008, 4);
    } finally { Gore6.contact = was; }
  });

  it('scales dramatically from light rounds to heavy hits, torso blowouts, and gigantic pasted gib clouds', () => {
    const light = layer();
    const heavy = layer();
    const blowout = layer();
    const gib = layer();
    bloodPuff(core(light), at, dir, 0.2);
    bloodPuff(core(heavy), at, dir, 0.9);
    bloodPuff(core(blowout), at, dir, 1, 1.85, 'blowout');
    bloodPuff(core(gib), at, dir, 1, 1.5, 'gib');
    expect(heavy.ring.data[9]).toBeGreaterThan(light.ring.data[9]! * 1.5);
    expect(heavy.ring.data[7]).toBeGreaterThan(light.ring.data[7]!);
    expect(blowout.ring.data[9]).toBeGreaterThan(heavy.ring.data[9]! * 1.8);
    expect(gib.ring.data[9]).toBeGreaterThan(heavy.ring.data[9]! * 2.5);
    expect(gib.ring.countLive(1.1)).toBeGreaterThan(heavy.ring.countLive(1.1) * 3);
    // Gigantic gib cloud hangs as a billowing crimson mist for over a second.
    expect(gib.ring.countLive(2.2)).toBeGreaterThanOrEqual(12);
  });

  it('has a hard cap a frame, and a new frame has its own', () => {
    const blood = layer();
    for (let i = 0; i < 40; i++) bloodPuff(core(blood, 2), at, dir, 0.3);
    const capped = blood.ring.countLive(2.02);
    // Only PUFF.perFrame bullet pops are admitted on the same frame (8 records each).
    expect(capped).toBe(PUFF.perFrame * 8);
    bloodPuff(core(blood, 2.016), at, dir, 0.3);
    expect(blood.ring.countLive(2.03)).toBe(capped + 8);
  });

  it('compiles splash, puff, mist and strand vertex/fragment shaders without pow(0, y) NaN traps and adds glint after body cap', () => {
    const blood = layer();
    const mat = (blood.ring.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const fake = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
      fragmentShader: '#include <map_pars_fragment>\n#include <map_fragment>\n#include <normal_fragment_maps>\n#include <lights_fragment_end>\n#include <tonemapping_fragment>',
    };
    mat.onBeforeCompile(fake as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    const stripComments = (s: string) => s.replace(/\/\/[^\n]*/g, '');
    expect(stripComments(fake.vertexShader)).not.toContain('pow(');
    expect(stripComments(fake.fragmentShader)).not.toContain('pow(');
    // Wet glint must be added AFTER the body colour clamp so fat drops can reach pale pinkish-white highlights.
    const capAt = fake.fragmentShader.indexOf('gl_FragColor.rgb = min(gl_FragColor.rgb');
    const glintAt = fake.fragmentShader.indexOf('gl_FragColor.rgb += bGlint;');
    expect(capAt).toBeGreaterThan(0);
    expect(glintAt).toBeGreaterThan(capAt);
    // No extra instanced attributes beyond aP, aV, aC, aF.
    expect(blood.ring.stride).toBe(16);
  });

  it('scales blood puffs and mists independently per event kind and with the overall multiplier', () => {
    const base = layer();
    const small = layer();
    const big = layer();
    const other = layer();
    const mistBase = layer();
    const mistSmall = layer();
    try {
      bloodPuff(core(base, 10), at, dir, 1, 1.2, 'gib');
      BLOOD_PUFF_SCALE.gib = 0.25;
      bloodPuff(core(small, 11), at, dir, 1, 1.2, 'gib');
      // Adjusting gib does not change bullet puffs.
      bloodPuff(core(other, 12), at, dir, 0.3, 1, 'bullet');
      BLOOD_PUFF_SCALE.gib = 2;
      bloodPuff(core(big, 13), at, dir, 1, 1.2, 'gib');

      expect(small.ring.data[9]!).toBeCloseTo(base.ring.data[9]! * 0.25, 3);
      expect(big.ring.data[9]!).toBeCloseTo(base.ring.data[9]! * 2, 3);

      const bulletRef = layer();
      BLOOD_PUFF_SCALE.gib = 1;
      bloodPuff(core(bulletRef, 14), at, dir, 0.3, 1, 'bullet');
      expect(other.ring.data[9]!).toBeCloseTo(bulletRef.ring.data[9]!, 4);

      // Overall × per-event scales bloodMist as well.
      bloodMist(core(mistBase, 15), at, 1, 'headshot');
      BLOOD_PUFF_SCALE.overall = 0.5;
      BLOOD_PUFF_SCALE.headshot = 0.5;
      bloodMist(core(mistSmall, 16), at, 1, 'headshot');
      expect(mistSmall.ring.data[9]!).toBeCloseTo(mistBase.ring.data[9]! * 0.25, 3);
    } finally {
      BLOOD_PUFF_SCALE.overall = 1;
      BLOOD_PUFF_SCALE.bullet = 1;
      BLOOD_PUFF_SCALE.shotgun = 1;
      BLOOD_PUFF_SCALE.headshot = 1;
      BLOOD_PUFF_SCALE.headburst = 1;
      BLOOD_PUFF_SCALE.limb = 1;
      BLOOD_PUFF_SCALE.blowout = 1;
      BLOOD_PUFF_SCALE.gib = 1;
    }
  });
});

describe('blood spurts overhaul', () => {
  const layer = () => new BloodLayer(new THREE.Scene(), makeUniforms(), { patch: () => null } as unknown as MaterialLibrary, 1024);
  const hitCore = (blood: BloodLayer, now = 1) => ({
    blood,
    bloodNow: now,
    floorAt: () => 0,
    wallAlong: () => null,
    stains: { book: () => {} },
  } as unknown as FxCore);
  const at = new THREE.Vector3(0, 1.2, 0);
  const dir = new THREE.Vector3(0, 0, -1);

  it('clears the punch mist before the next blow and puts most drops past the cheek', () => {
    for (const crushed of [false, true]) {
      const blood = layer();
      const add = vi.spyOn(blood, 'add');
      const puff = vi.spyOn(blood, 'puff');
      const splash = vi.spyOn(blood, 'splash');
      bloodPunch(hitCore(blood), at, dir, crushed);
      expect(puff).toHaveBeenCalledOnce();
      expect(splash).toHaveBeenCalledOnce();
      expect(puff.mock.calls[0]![0]).toBeGreaterThan(at.x);
      expect(add.mock.calls.length).toBeLessThan(24);
      expect(add.mock.calls.filter(d => d[3] > 0).length).toBeGreaterThan(10);
      expect(blood.ring.countLive(1)).toBeGreaterThan(10);
      expect(blood.ring.countLive(1.5)).toBe(0);
    }
  });

  it('opens a short web and throws mostly forward droplets on the knife-hand frame', () => {
    const blood = layer();
    const add = vi.spyOn(blood, 'add');
    const splash = vi.spyOn(blood, 'splash');
    const puff = vi.spyOn(blood, 'puff');
    bloodChop(hitCore(blood), at, dir);
    expect(splash).toHaveBeenCalled();
    expect(puff).toHaveBeenCalledOnce();
    const drops = add.mock.calls;
    expect(drops.length).toBeGreaterThan(24);
    expect(drops.filter(d => d[5] < 0).length).toBeGreaterThan(drops.length * 0.6);
    expect(drops.some(d => d[5] > 0)).toBe(true);
    expect(drops.every(d => d[7] < 0.01)).toBe(true);
    expect(blood.ring.countLive(1)).toBeGreaterThan(24);
    expect(blood.ring.countLive(3)).toBe(0);
  });

  it('fires one short, tight pulse from the entry, including on vertical plunges', () => {
    for (const into of [dir, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0.48, -0.88)]) {
      const blood = layer();
      const core = hitCore(blood);
      const wall = vi.spyOn(core, 'wallAlong');
      const add = vi.spyOn(blood, 'add');
      bloodStab(core, at, into);
      expect(wall).toHaveBeenCalledOnce();
      const axis = new THREE.Vector3().fromArray(wall.mock.calls[0]!, 3);
      expect(axis.length()).toBeCloseTo(1);
      expect(axis.dot(into)).toBeLessThan(-0.45);
      expect(add.mock.calls.length).toBeGreaterThan(10);
      let peak = 0;
      for (const shot of add.mock.calls) {
        expect(shot.slice(0, 3)).toEqual(at.toArray());
        const v = new THREE.Vector3(shot[3], shot[4], shot[5]);
        peak = Math.max(peak, v.length());
        expect(v.normalize().dot(axis)).toBeGreaterThan(0.94);
        expect(shot[9]).toBeLessThan(0.08);
      }
      expect(peak).toBeGreaterThan(12);
      expect(blood.ring.countLive(1.01)).toBeGreaterThan(0);
      expect(blood.ring.countLive(1.3)).toBe(0);
    }
  });

  it('keeps bloodHit at or under 9 records with width ratio >= 8 and >= 60% fine strands', () => {
    const blood = layer();
    const addSpy = vi.spyOn(blood, 'add');
    const mistSpy = vi.spyOn(blood, 'mist');

    for (let burst = 0; burst < 20; burst++) {
      addSpy.mockClear();
      mistSpy.mockClear();
      bloodHit(hitCore(blood, 1 + burst * 0.2), at, dir, 1);

      const strandCount = addSpy.mock.calls.length;
      const totalRecords = strandCount + mistSpy.mock.calls.length;
      expect(totalRecords).toBeLessThanOrEqual(9);
      expect(strandCount).toBeGreaterThanOrEqual(5);

      const widths = addSpy.mock.calls.map(c => c[6]);
      const maxW = Math.max(...widths);
      const minW = Math.min(...widths);
      expect(maxW / minW).toBeGreaterThanOrEqual(8);

      const fineCount = widths.filter(w => w <= FINE_HALF_MAX).length;
      expect(fineCount / strandCount).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('produces all four droplet/strand shapes across 50 bloodHit bursts', () => {
    const blood = layer();
    const seen = new Set<StrandShape>();

    for (let burst = 0; burst < 50; burst++) {
      blood.ring.clear();
      bloodHit(hitCore(blood, 1 + burst * 0.2), at, dir, 1);
      const d = blood.ring.data;
      for (let i = 0; i < blood.ring.highCount; i++) {
        const o = i * blood.ring.stride;
        // Strands have positive opacity (aC.w > 0); check non-fine strands as well as all strands.
        if (d[o + 11]! > 0 && d[o + 9]! > FINE_HALF_MAX) {
          seen.add(strandShape(d[o + 15]!));
        }
      }
    }

    expect(seen).toEqual(new Set<StrandShape>(['round', 'teardrop', 'beaded', 'satellite']));
  });

  it('uses darker venous tones for bloodHit (<= 0.7x old mean, fat darker than fine) while bloodJet stays arterial', () => {
    // BLOOD.arterial must remain untouched because floor stains and other systems rely on it.
    expect(BLOOD.arterial).toEqual({ r: 0.2, g: 0.0042, b: 0.0052 });

    const blood = layer();
    let fatToneSum = 0;
    let fatN = 0;
    let fineToneSum = 0;
    let fineN = 0;
    let redSum = 0;
    let totalN = 0;

    for (let burst = 0; burst < 30; burst++) {
      blood.ring.clear();
      bloodHit(hitCore(blood, 1 + burst * 0.2), at, dir, 1);
      const d = blood.ring.data;
      for (let i = 0; i < blood.ring.highCount; i++) {
        const o = i * blood.ring.stride;
        if (d[o + 11]! <= 0) continue; // skip mist
        const tone = d[o + 8]!;
        const half = d[o + 9]!;
        const r = BLOOD.venous.r + (BLOOD.arterial.r - BLOOD.venous.r) * tone;
        redSum += r;
        totalN++;
        if (half >= 0.018) { fatToneSum += tone; fatN++; }
        if (half <= FINE_HALF_MAX) { fineToneSum += tone; fineN++; }
      }
    }

    const oldMeanRed = 0.06 + (0.2 - 0.06) * 0.55; // 0.137
    const newMeanRed = redSum / totalN;
    expect(newMeanRed).toBeLessThanOrEqual(oldMeanRed * 0.7);
    expect(newMeanRed).toBeGreaterThan(0.045); // clearly red, never black oil
    expect(fatN).toBeGreaterThan(0);
    expect(fineN).toBeGreaterThan(0);
    expect(fatToneSum / fatN).toBeLessThan(fineToneSum / fineN);

    // bloodJet keeps arterial tone on its pressurized jet strands.
    blood.ring.clear();
    bloodJet(hitCore(blood, 20), at, dir, 1);
    const d = blood.ring.data;
    const jetTones: number[] = [];
    for (let i = 0; i < blood.ring.highCount; i++) {
      const o = i * blood.ring.stride;
      if (d[o + 11]! > 0 && d[o + 9]! < 0.018) jetTones.push(d[o + 8]!);
    }
    const meanJetTone = jetTones.reduce((a, b) => a + b, 0) / jetTones.length;
    expect(meanJetTone).toBeGreaterThan(0.8);
  });
});

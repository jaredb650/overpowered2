import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { EXPLOSION_RECIPES, SHOCK_WALLS, explosion, thermoPulse, type ExplosionRecipeKind } from './explosions';
import { flameLick, smokeWisp } from './fire';
import { flame, jet } from './misc';
import { napalm } from './napalm';

function makeCore(): FxCore {
  return new FxCore({
    time: { elapsed: 10, playerElapsed: 20, dt: 1 / 60, playerDt: 1 / 60 },
    world: { nav: { groundHeight: () => 0 } },
    physics: { raycastInto: () => false },
    render: {
      scene: new THREE.Scene(), viewScene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
      materials: { patch() {} }, decals: { add() {} }, lights: { flash() {} },
      post: { flash() {}, chromatic() {}, radialBlur() {} },
    },
  } as unknown as Ctx);
}

// Read the actual spawn records, including any delayed embers still waiting for their birth time.
function records(core: FxCore) {
  const { ring } = core.smoke;
  const attr = (name: string) => ring.geometry.getAttribute(name);
  const result = [];
  for (let i = 0; i < ring.cap; i++) {
    if (ring.deaths[i]! > core.now) {
      result.push({ mode: attr('aR').getW(i), birth: attr('aP').getW(i), life: attr('aV').getW(i) });
    }
  }
  return result;
}

describe('fire and explosion particles', () => {
  it('keeps the coloured blast families on their own spectrum, including their lingering fire', () => {
    const core = makeCore();
    const at = new THREE.Vector3(0, 0.25, -8);
    const coloured = new Set(['plasma', 'plasmaBurst', 'orbital', 'enemy', 'acid', 'finisher',
      'lanceCombo', 'lanceComboSticky', 'lanceComboArc', 'lanceComboImplosion']);
    for (const kind of Object.keys(EXPLOSION_RECIPES) as ExplosionRecipeKind[]) {
      core.clear();
      explosion(core, at, { kind, radius: EXPLOSION_RECIPES[kind].base });
      const modes = records(core).map(p => p.mode);
      expect(modes.includes(SmokeMode.Energy), kind).toBe(coloured.has(kind));
      expect(modes.includes(SmokeMode.Fire), kind).toBe(!coloured.has(kind));
      if (coloured.has(kind)) {
        expect(modes, kind).not.toContain(SmokeMode.Flame);
        expect(modes, kind).not.toContain(SmokeMode.Backlit);
      }
    }
  });

  it('opens on the first world frame, clears the centre first and leaves smoke after the burst', () => {
    const core = makeCore();
    explosion(core, new THREE.Vector3(0, 0.25, -8), { kind: 'barrel', radius: 7 });
    const particles = records(core);
    const fire = particles.filter(p => p.mode === SmokeMode.Fire);
    expect(fire).toHaveLength(18);
    expect(fire.every(p => p.birth < core.now && p.birth + p.life > core.now)).toBe(true);
    // The core is drawn last, over the outer lobes.
    expect(fire.at(-1)!.life).toBeLessThan(fire[0]!.life);
    expect(Math.max(...fire.map(p => p.life))).toBeCloseTo(0.28);
    expect(particles.some(p => p.mode === SmokeMode.Backlit && p.life > 0.7)).toBe(true);
  });

  it('distinguishes burning surfaces and drifting soot from directed streams', () => {
    const core = makeCore();
    const at = new THREE.Vector3(0, 0, -4);
    const up = new THREE.Vector3(0, 1, 0);
    napalm(core, at, up, 2.5, 1);
    expect(records(core).map(p => p.mode)).toContain(SmokeMode.Flame);
    core.clear();
    flameLick(core, 0, 0, -4, 0.5, 1);
    smokeWisp(core, 0, 0, -4, 0.5, 1);
    expect(records(core).map(p => p.mode)).toEqual(expect.arrayContaining([SmokeMode.Flame, SmokeMode.Soot]));
    core.clear();
    flame(core, at, up);
    jet(core, at, up, 2);
    expect(records(core).map(p => p.mode)).toEqual([SmokeMode.Jet, SmokeMode.Jet, SmokeMode.Jet]);
  });

  it.each(['thermoRocket', 'thermobaric'] as const)('%s covers its footprint in a few frames and burns where it stopped', kind => {
    const core = makeCore();
    const R = EXPLOSION_RECIPES[kind].base;
    explosion(core, new THREE.Vector3(0, 0.25, 0), { kind, radius: R });
    const { ring } = core.smoke;
    const { data, stride } = ring;
    // The vertex shader's own path and size (layers/smoke.ts, gpu/glsl.ts `dragged`), out along the floor.
    const edge = (after: number): number => {
      let far = 0;
      for (let i = 0; i < ring.highCount; i++) {
        const d = data.subarray(i * stride, (i + 1) * stride);
        const age = core.now + after - d[3]!;
        if (d[19] !== SmokeMode.Fire || age < 0 || age >= d[7]!) continue;
        const f = (1 - Math.exp(-d[14]! * age)) / d[14]!;
        const size = d[12]! + (d[13]! - d[12]!) * (1 - (1 - age / d[7]!) ** 3);
        far = Math.max(far, Math.hypot(d[0]! + d[4]! * f, d[2]! + d[6]! * f) + size);
      }
      return far;
    };
    // An open burst on the frame it goes off, its whole width by the second frame at 30 fps, and no creep after.
    expect(edge(0)).toBeGreaterThan(R * 0.55);
    expect(edge(1 / 30)).toBeGreaterThan(R * 0.8);
    expect(edge(0.1)).toBeGreaterThan(R * 0.9);
    expect(edge(0.4)).toBeLessThan(edge(0.1) * 1.08);

    const particles = records(core);
    const left = (mode: SmokeMode, at: number) => particles.filter(p => p.mode === mode && p.birth + p.life > core.now + at).length;
    expect(left(SmokeMode.Fire, 0.6)).toBeGreaterThan(5);
    expect(left(SmokeMode.Flame, 0.8)).toBeGreaterThan(5);
    expect(left(SmokeMode.Backlit, 1.4)).toBeGreaterThan(5);
    // Six of them at once still fit the ring.
    expect(particles.length).toBeLessThan(ring.cap / 6);
  });

  it.each([2.52, 3.6])('keeps a visible rim on a small %s m head without giving it a full-size wall', radius => {
    const core = makeCore();
    thermoPulse(core, new THREE.Vector3(0, 1, 0), radius);
    const d = core.walls.ring.data;
    expect(d[4]).toBe(343);
    expect(d[5]).toBeCloseTo(radius * SHOCK_WALLS.thermoRocket!.reach);
    expect(d[11]).toBeLessThan(0);
    expect(d[3]! + d[10]!).toBeGreaterThan(core.now + 2 / 30);
  });

  it('shows a wall at the speed of sound for several frames, however small the blast', () => {
    for (const kind of ['thermoRocket', 'thermobaric'] as const) {
      const core = makeCore();
      expect(SHOCK_WALLS[kind]!.speed).toBe(343);
      explosion(core, new THREE.Vector3(0, 0.25, 0), { kind, radius: 6 });
      const d = core.walls.ring.data;
      expect(d[11]).toBeLessThan(0);
      // Already moving on its first frame (the shader draws nothing at age 0), and up for another frame at 30 fps.
      expect(d[3]).toBeLessThan(core.now);
      expect(d[3]! + d[10]!).toBeGreaterThan(core.now + 1 / 30);
    }
  });
});

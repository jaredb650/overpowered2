import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { EXPLOSION_RECIPES, explosion, type ExplosionRecipeKind } from './explosions';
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
    const coloured = new Set(['plasma', 'plasmaBurst', 'enemy', 'acid', 'finisher',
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
});

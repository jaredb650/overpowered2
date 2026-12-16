/**
 * Visuals for the Kiln's fuel mods (weapons/kilnMods.ts): gel thickener and thermite additive.
 *
 * Plain napalm stays in recipes/napalm.ts; this layers each mod's signature on top of the stream, its splashes and its
 * burning pools, for the shooter and for watching teammates in co-op alike.
 * - Gel (`FUEL.gel`): heavy, dark-amber burning globs dripping off the rope, wide viscous floor splatters, thick oily
 *   smoke and low crimson-orange molten pool glow.
 * - Thermite (`FUEL.thermite`): showers of blinding white-gold sparks off the stream, violent ricocheting magnesium
 *   spark bursts on impact, and sizzling white-hot sparkler pools throwing pale oxide smoke and harsh white glare.
 */
import * as THREE from 'three';
import { TAU, rand } from '../../core/math';
import { FUEL, LOOK_STEP, type FuelCode } from '../../weapons/kilnMods';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { FIRE, SPARK } from '../palette';
import { tangents } from './bursts';

const STRIDE = 6;

const GEL_DRIP = hot(0xc83a08, 2.4);
const GEL_GLOW = hot(0xd83206, 0.58);
const GEL_SMOKE = hot(0x52463c, 0.85);
const GEL_SMOKE_LIGHT = hot(0x6e6054, 0.88);

const THERMITE_GLOW = hot(0xfff4d6, 1.35);
const THERMITE_FUME = hot(0xd4dce4, 0.92);
const THERMITE_LIGHT = 0xfff0cc;

const _t = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Mod-specific particles peeling off the Kiln's hose chain this frame. Stock napalm (`fuel === 0`) does nothing. */
export function kilnHose(core: FxCore, chain: Float32Array, count: number): void {
  const dt = core.ctx.time.dt;
  if (dt <= 0 || count < 2) return;
  const b = core.birth;
  const s = core.smoke;
  let thermiteMid = -1;
  for (let i = 0; i < count - 1; i++) {
    const o = i * STRIDE;
    const q = o + STRIDE;
    if (chain[q + 5] === 1) continue;
    const look = Math.floor(chain[o + 4]! / LOOK_STEP);
    const fuel = look % 3;
    if (fuel === FUEL.napalm) continue;
    const age = chain[o + 3]!;
    if (age < 0.05) continue;

    if (fuel === FUEL.gel) {
      // Heavy viscous globs dropping quickly straight down from the thick rope.
      if (Math.random() < dt * 4.5) {
        const t = Math.random();
        const x = chain[o]! + (chain[q]! - chain[o]!) * t;
        const y = chain[o + 1]! + (chain[q + 1]! - chain[o + 1]!) * t;
        const z = chain[o + 2]! + (chain[q + 2]! - chain[o + 2]!) * t;
        const st = core.streaks.begin(Math.random() < 0.55 ? GEL_DRIP : SPARK.orange, b, rand(0.28, 0.5), -22, -1e6, 0.045, 0.2);
        st.add(x, y, z, rand(-0.45, 0.45), rand(-1.6, -0.3), rand(-0.45, 0.45), rand(0.045, 0.075));
      }
      if (age > 0.14 && Math.random() < dt * 2.2) {
        const size = 0.3 + age * 0.45;
        s.begin(Math.random() < 0.5 ? GEL_SMOKE : GEL_SMOKE_LIGHT, 0.52, b, rand(1.3, 2.1), size, size * rand(2.0, 2.8), 1.1, 1.3, 0.24, SmokeMode.Soot);
        s.add(chain[o]! + rand(-0.1, 0.1), chain[o + 1]! + 0.1, chain[o + 2]! + rand(-0.1, 0.1), rand(-0.3, 0.3), rand(0.4, 1.0), rand(-0.3, 0.3), rand(-0.8, 0.8));
      }
    } else if (fuel === FUEL.thermite) {
      if (thermiteMid < 0 && i >= Math.floor(count / 3)) thermiteMid = o;
      // Blinding white-gold thermite sparks spraying off the burning metal stream.
      const n = Math.floor(dt * 14 * (0.4 + age) + Math.random());
      if (n > 0) {
        const col = Math.random() < 0.55 ? SPARK.white : SPARK.yellow;
        const st = core.streaks.begin(col, b, rand(0.28, 0.58), -15, -1e6, 0.035, 0.45, 0, 0, 0.35, 0.55);
        for (let k = 0; k < n; k++) {
          const t = Math.random();
          const x = chain[o]! + (chain[q]! - chain[o]!) * t;
          const y = chain[o + 1]! + (chain[q + 1]! - chain[o + 1]!) * t;
          const z = chain[o + 2]! + (chain[q + 2]! - chain[o + 2]!) * t;
          st.add(x, y, z, rand(-3.6, 3.6), rand(-1.2, 3.4), rand(-3.6, 3.6), rand(0.015, 0.028));
        }
      }
      if (age > 0.18 && Math.random() < dt * 1.4) {
        const size = 0.22 + age * 0.4;
        s.begin(THERMITE_FUME, 0.38, b, rand(1.0, 1.7), size, size * rand(2.2, 3.0), 1.1, 1.5, 0.2, SmokeMode.Soot);
        s.add(chain[o]! + rand(-0.08, 0.08), chain[o + 1]! + 0.15, chain[o + 2]! + rand(-0.08, 0.08), rand(-0.35, 0.35), rand(0.8, 1.6), rand(-0.35, 0.35), rand(-1, 1));
      }
    }
  }
  if (thermiteMid >= 0 && Math.random() < dt * 18) {
    _p.set(chain[thermiteMid]!, chain[thermiteMid + 1]!, chain[thermiteMid + 2]!);
    core.ctx.render.lights.flash(_p, THERMITE_LIGHT, rand(8, 12), 10, 0.09);
  }
}

/** Extra splash on impact for a fuel mod: thick splattering gel globs, or a violent thermite spark shower. */
export function kilnSplash(core: FxCore, position: THREE.Vector3, normal: THREE.Vector3, fuel: FuelCode): void {
  const { x, y, z } = position;
  const b = core.birth;
  tangents(normal, _t, _b);
  const floor = normal.y > 0.7 ? y : -1e6;

  if (fuel === FUEL.gel) {
    const st = core.streaks.begin(GEL_DRIP, b, rand(0.32, 0.55), -22, floor, 0.04, 0.25, 0, 0, 0.05, 0.2);
    for (let i = 0; i < 6; i++) {
      const a = rand(0, TAU);
      const v = rand(1.8, 4.8);
      const u = rand(0.8, 2.4);
      st.add(x, y, z,
        (_t.x * Math.cos(a) + _b.x * Math.sin(a)) * v + normal.x * u,
        (_t.y * Math.cos(a) + _b.y * Math.sin(a)) * v + normal.y * u,
        (_t.z * Math.cos(a) + _b.z * Math.sin(a)) * v + normal.z * u,
        rand(0.04, 0.07));
    }
    core.smoke.begin(GEL_GLOW, 1, b, rand(0.28, 0.42), 0.75, 1.35, 1, 0, 0.15, SmokeMode.Glow);
    core.smoke.add(x + normal.x * 0.08, y + normal.y * 0.08, z + normal.z * 0.08, 0, 0, 0);
  } else if (fuel === FUEL.thermite) {
    const stW = core.streaks.begin(SPARK.white, b, rand(0.35, 0.75), -16, floor, 0.035, 0.5, 0, 0, 0.45, 0.65);
    const stY = core.streaks.begin(SPARK.yellow, b, rand(0.4, 0.8), -15, floor, 0.035, 0.45, 0, 0, 0.4, 0.6);
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU);
      const v = rand(2.5, 7.5);
      const u = rand(2.2, 6.2);
      (i < 6 ? stW : stY).add(x, y, z,
        (_t.x * Math.cos(a) + _b.x * Math.sin(a)) * v + normal.x * u,
        (_t.y * Math.cos(a) + _b.y * Math.sin(a)) * v + normal.y * u,
        (_t.z * Math.cos(a) + _b.z * Math.sin(a)) * v + normal.z * u,
        rand(0.016, 0.03));
    }
    core.smoke.begin(THERMITE_GLOW, 1, b, rand(0.16, 0.26), 0.45, 0.9, 1, 0, 0.1, SmokeMode.Glow);
    core.smoke.add(x + normal.x * 0.1, y + normal.y * 0.1, z + normal.z * 0.1, 0, 0, 0);
    _p.copy(position).addScaledVector(normal, 0.35);
    core.ctx.render.lights.flash(_p, THERMITE_LIGHT, rand(6, 9), 7, 0.12);
  }
}

/**
 * One frame of a fuel mod's burning pool on `normal`, drawn on top of the base napalm / world fire so the pool's look
 * stays unmistakably gel or thermite regardless of the map's fire layer.
 */
export function kilnPatch(core: FxCore, position: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number, fuel: FuelCode): void {
  const dt = core.ctx.time.dt;
  if (dt <= 0 || heat <= 0) return;
  const s = core.smoke;
  const b = core.birth;
  tangents(normal, _t, _b);
  const wall = normal.y < 0.6;
  const floor = normal.y > 0.7 ? position.y : -1e6;

  if (fuel === FUEL.gel) {
    // Broad molten crimson-orange tar glow and thick dark oily billows.
    if (Math.random() < dt * 5 * heat) {
      s.begin(GEL_GLOW, 1, b, rand(0.35, 0.55), radius * 1.9, radius * 2.2, 1, 0, 0.2, SmokeMode.Glow);
      s.add(position.x + normal.x * 0.1, position.y + normal.y * 0.1, position.z + normal.z * 0.1, 0, 0, 0);
    }
    if (Math.random() < dt * 2.4 * heat * (0.6 + radius)) {
      const size = rand(0.45, 0.78) * (0.75 + radius * 0.35);
      s.begin(Math.random() < 0.5 ? GEL_SMOKE : GEL_SMOKE_LIGHT, 0.55, b, rand(1.6, 2.6), size, size * rand(2.0, 2.7), 1, 1.5, 0.24, SmokeMode.Soot);
      s.add(
        position.x + normal.x * 0.25 + rand(-radius * 0.5, radius * 0.5),
        position.y + normal.y * 0.25 + 0.55,
        position.z + normal.z * 0.25 + rand(-radius * 0.5, radius * 0.5),
        rand(-0.25, 0.25), rand(0.6, 1.3), rand(-0.25, 0.25), rand(-0.8, 0.8),
      );
    }
    if (Math.random() < dt * (wall ? 4.5 : 2.5) * heat * radius) {
      const a = rand(0, TAU);
      const d = Math.sqrt(Math.random()) * radius * 0.8;
      const ox = position.x + (_t.x * Math.cos(a) + _b.x * Math.sin(a)) * d + normal.x * 0.08;
      const oy = position.y + (_t.y * Math.cos(a) + _b.y * Math.sin(a)) * d + normal.y * 0.08;
      const oz = position.z + (_t.z * Math.cos(a) + _b.z * Math.sin(a)) * d + normal.z * 0.08;
      const st = core.streaks.begin(Math.random() < 0.5 ? GEL_DRIP : FIRE.orange, b, rand(0.35, 0.7), wall ? -14 : -10, floor, 0.04, 0.2);
      st.add(ox, oy, oz, rand(-0.5, 0.5), wall ? rand(-0.6, 0.1) : rand(0.8, 2.0), rand(-0.5, 0.5), rand(0.035, 0.055));
    }
  } else if (fuel === FUEL.thermite) {
    // Continuous white-gold sparkler fountain spitting from the molten pool.
    const sparks = Math.floor(dt * 38 * (0.5 + radius) * heat + Math.random());
    if (sparks > 0) {
      const stW = core.streaks.begin(SPARK.white, b, rand(0.35, 0.75), -14, floor, 0.03, 0.5, 0, 0, 0.45, 0.65);
      const stY = core.streaks.begin(SPARK.yellow, b, rand(0.4, 0.85), -13, floor, 0.03, 0.45, 0, 0, 0.4, 0.6);
      for (let i = 0; i < sparks; i++) {
        const a = rand(0, TAU);
        const d = Math.sqrt(Math.random()) * radius * 0.85;
        const ox = position.x + (_t.x * Math.cos(a) + _b.x * Math.sin(a)) * d + normal.x * 0.08;
        const oy = position.y + (_t.y * Math.cos(a) + _b.y * Math.sin(a)) * d + normal.y * 0.08;
        const oz = position.z + (_t.z * Math.cos(a) + _b.z * Math.sin(a)) * d + normal.z * 0.08;
        const sa = rand(0, TAU);
        const h = rand(0.9, 3.4);
        const u = rand(2.2, 5.2);
        (i & 1 ? stW : stY).add(
          ox, oy, oz,
          (_t.x * Math.cos(sa) + _b.x * Math.sin(sa)) * h + normal.x * u,
          (_t.y * Math.cos(sa) + _b.y * Math.sin(sa)) * h + normal.y * u,
          (_t.z * Math.cos(sa) + _b.z * Math.sin(sa)) * h + normal.z * u,
          rand(0.014, 0.026),
        );
      }
    }
    // Blinding incandescent slag glow hugging the surface.
    if (Math.random() < dt * 7 * heat) {
      s.begin(THERMITE_GLOW, 1, b, rand(0.22, 0.38), radius * 1.4, radius * 1.75, 1, 0, 0.16, SmokeMode.Glow);
      s.add(position.x + normal.x * 0.12, position.y + normal.y * 0.12, position.z + normal.z * 0.12, 0, 0, 0);
    }
    // Pale silver-white oxide fume rising off the reaction.
    if (Math.random() < dt * 1.8 * heat * (0.5 + radius)) {
      const size = rand(0.32, 0.56) * (0.7 + radius * 0.35);
      s.begin(THERMITE_FUME, 0.4, b, rand(1.3, 2.2), size, size * rand(2.0, 2.8), 1, 1.7, 0.2, SmokeMode.Soot);
      s.add(position.x + normal.x * 0.28, position.y + normal.y * 0.28 + 0.6, position.z + normal.z * 0.28, rand(-0.3, 0.3), rand(1.0, 1.9), rand(-0.3, 0.3), rand(-1, 1));
    }
    // Harsh white-gold jittering glare on surrounding walls and floor.
    if (Math.random() < dt * 5 * heat) {
      _p.copy(position).addScaledVector(normal, 0.55);
      core.ctx.render.lights.flash(_p, THERMITE_LIGHT, (4.5 + radius * 5.5) * heat, 6 + radius * 3.5, 0.22);
    }
  }
}

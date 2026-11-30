/**
 * The works' overhead sodium lamp: a caged prismatic globe under a spun reflector, on a conduit drop.
 * `setLit(false)` takes the lens and the reflector's glow to black in one step, which is what `tallow_blackout` does
 * to `tallow_lamp_1..8` one after another.
 *
 * Origin: the ceiling, at the centre of the canopy plate. The fixture hangs 0.82 m toward -Y.
 */
import * as THREE from 'three';
import type { DynamicLights } from '../../../core/contracts';
import { TALLOW, Parts, cached, mesh, lathe, tube, rod, chamferBox, tallowMaterials, glowMaterial } from './core';

export const TALLOW_LAMP = {
  drop: 0.82,
  radius: 0.31,
  /** A fixture light that matches the lens. */
  light: { color: TALLOW.sodium, intensity: 26, radius: 13 },
} as const;

export interface TallowLamp {
  group: THREE.Group;
  /** Centre of the globe: where the light is. */
  lightSocket: THREE.Object3D;
  readonly lit: boolean;
  setLit(on: boolean): void;
  /**
   * Gives the lamp a real light from the renderer's fixture pool (`ctx.render.lights`), switched by `setLit`. Call it
   * after the lamp is placed in the world. Does nothing if the pool has no fixtures.
   */
  attachLight(lights: DynamicLights, spec?: { intensity?: number; radius?: number }): void;
  dispose(): void;
}

function build(): Parts {
  const b = new Parts();
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid;
  // Canopy on the ceiling, a conduit drop with a union, and a second conduit off to one side.
  b.round(lathe([0.03, -0.05, 0.1, -0.05, 0.125, -0.02, 0.125, 0], 10), M);
  b.round(rod([0, -0.3, 0], [0, -0.05, 0], 0.022, 6), E);
  b.round(lathe([0.034, -0.2, 0.034, -0.15], 6), S);
  b.round(tube([0.1, -0.385, 0, 0.2, -0.38, 0, 0.27, -0.3, 0, 0.28, -0.12, 0, 0.28, 0, 0], 0.014, 5, 2), E);
  // Gear housing: a finned casting.
  b.round(lathe([0.07, -0.47, 0.115, -0.45, 0.115, -0.33, 0.085, -0.3, 0.03, -0.3], 12), S);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.steel(new THREE.BoxGeometry(0.03, 0.11, 0.008), M, { at: [Math.cos(a) * 0.126, -0.39, Math.sin(a) * 0.126], rot: [0, -a, 0] });
  }
  // The reflector, outside. Its rim is rolled.
  b.round(lathe([0.3, -0.635, 0.312, -0.625, 0.305, -0.61, 0.1, -0.47], 16), M);
  // The reflector's inside, lit by the lamp it holds: brightest at the neck.
  b.glow(lathe([0.095, -0.475, 0.3, -0.635], 16), TALLOW.sodium, 1, { grade: (p, c) => c.multiplyScalar(0.5 - 1.25 * (Math.hypot(p.x, p.z) - 0.095)) }, 'lens');
  // The globe: ribbed glass, alternate ribs catching more of the arc, and the hot spot at its foot.
  const ribs = 16;
  b.glow(lathe([0.03, -0.79, 0.07, -0.775, 0.098, -0.72, 0.104, -0.64, 0.09, -0.54, 0.08, -0.5], ribs, { soft: true }), TALLOW.sodium, 1, {
    grade: (p, c) => {
      const rib = Math.floor(((Math.atan2(p.z, p.x) / (Math.PI * 2) + 1) % 1) * ribs + 0.5) % 2;
      c.multiplyScalar((rib ? 2.9 : 2.1) * (0.75 + 0.25 * Math.min(1, (p.y + 0.79) / 0.2)));
    },
  }, 'lens');
  b.glow(lathe([0, -0.792, 0.03, -0.79], 8), TALLOW.sodium, 4.2, {}, 'lens');
  // The guard: three hoops and six ribs that meet under the globe.
  for (const [r, y] of [[0.135, -0.66], [0.128, -0.74], [0.07, -0.815]] as const) {
    b.round(new THREE.TorusGeometry(r, 0.006, 3, 12), E, { at: [0, y, 0], rot: [Math.PI / 2, 0, 0] });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const c = Math.cos(a), s = Math.sin(a);
    b.round(tube([c * 0.16, -0.56, s * 0.16, c * 0.135, -0.66, s * 0.135, c * 0.128, -0.74, s * 0.128, c * 0.07, -0.815, s * 0.07], 0.005, 3, 2), E);
  }
  return b;
}

export function createTallowLamp(): TallowLamp {
  const built = cached('lamp', build);
  const group = new THREE.Group();
  group.name = 'tallow:lamp';
  mesh(group, built, 'steel', tallowMaterials().steel);
  const lensMat = glowMaterial();
  mesh(group, built, 'lens', lensMat);
  const lightSocket = new THREE.Object3D();
  lightSocket.name = 'light';
  lightSocket.position.set(0, -0.66, 0);
  group.add(lightSocket);

  let lit = true;
  let pool: DynamicLights | null = null;
  let fixture = -1;
  const lamp: TallowLamp = {
    group, lightSocket,
    get lit() { return lit; },
    setLit(on) {
      lit = on;
      lensMat.color.setScalar(on ? 1 : 0);
      if (pool && fixture >= 0) pool.setFixtureEnabled?.(fixture, on);
    },
    attachLight(lights, spec = {}) {
      if (!lights.addFixture || fixture >= 0) return;
      group.updateWorldMatrix(true, true);
      pool = lights;
      fixture = lights.addFixture({
        position: lightSocket.getWorldPosition(new THREE.Vector3()),
        color: TALLOW_LAMP.light.color,
        intensity: spec.intensity ?? TALLOW_LAMP.light.intensity,
        radius: spec.radius ?? TALLOW_LAMP.light.radius,
        enabled: lit,
      });
    },
    dispose() {
      if (pool && fixture >= 0) pool.removeFixture?.(fixture);
      fixture = -1;
      lensMat.dispose();
    },
  };
  return lamp;
}

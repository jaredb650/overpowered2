import type { Model } from '../model';
import { add, cone, cyl, ellipsoid, mix, norm, scale, sub, torus, type V3 } from '../sdf';
import { B, type Sk } from '../parts/skeleton';
import { raw, bloodLine, cable, gunmetal, piston, port, redGlow, sides, plateBox } from '../parts/elite';
import { steel } from '../parts/materials';

interface Body {
  W: number;
  front(y: number, x?: number): number;
  back(y: number, x?: number): number;
}

/** The load-bearing frame stays with the skin. Each ram stops before a joint so a severed
 * limb takes its own machinery with it, and a bent knee never drags rods through the calf. */
export function cyborg(m: Model, sk: Sk, b: Body, mass: number): void {
  const q = Math.sqrt(mass);
  const metal = gunmetal(0.45);
  for (const s of sides) {
    // Swept ribs, rooted in the sternum and terminating in the obliques.
    for (let i = 0; i < 4; i++) {
      const y = 1.36 - i * 0.055;
      const bone = i < 3 ? B.chest : B.spine;
      const x = s * (0.145 - 0.009 * i) * b.W;
      const rib = (t: number, dy: number): V3 => [x * t, y + dy, b.front(y + dy, x * t) + 0.006];
      const a = rib(0.22, 0), c = rib(0.97, -0.034);
      cable(m, [a, rib(0.65, -0.006), c], bone, 0.012, false);
      m.add(cyl(a, rib(0.65, -0.006), 0.014, 0.003), steel, bone, { rigid: true });
      port(m, c, [s * 0.55, 0, 1], bone, 0.013);
    }
    const x = s * 0.056 * b.W;
    bloodLine(m, [[x, 1.21, b.front(1.21, x)], [x * 1.6, 1.128, b.front(1.128, x) + 0.018],
      [x, 1.02, b.front(1.02, x)]], B.spine, 0.012);
    piston(m, [x, 1.46, b.back(1.46, x)], [x * 1.45, 1.25, b.back(1.25, x)], B.chest, 0.019);
    // A diagonal actuator braces the exposed hip. Paired clavicle rods lead into
    // the shoulder bearing under the pauldron.
    const hip = s * 0.1 * b.W;
    piston(m, [s * 0.034, 0.91, b.front(0.91, s * 0.034)], [hip, 1.025, b.front(1.025, hip)], B.hips, 0.018);
    const { upper, fore, hand } = sk.armBones(s);
    const shoulder = sk.pos[upper]!;
    const bearing = add(shoulder, [s * 0.052 * q, 0, 0.035 * q]);
    port(m, bearing, [s * 0.84, 0.18, 0.55], upper, 0.034 * q);
    piston(m, [x, 1.47, b.front(1.47, x)], [s * 0.156 * b.W, 1.44, 0.084 * q], B.chest, 0.015);
    const { thigh, shin, foot } = sk.legBones(s);
    for (const [bone, end, r, taper] of [
      [upper, fore, 0.065, 0.8], [fore, hand, 0.053, 0.69],
      [thigh, shin, 0.09, 0.74], [shin, foot, 0.066, 0.64],
    ] as const) {
      const a = sk.pos[bone]!, z = sk.pos[end]!, axis = norm(sub(z, a));
      const radius = r * q;
      const at = (t: number, x: number, depth: number) =>
        add(mix(a, z, t), scale([s * x, 0, depth], radius * (1 - (1 - taper) * t)));
      const muscle = bone === thigh || bone === upper;
      if (muscle) {
        m.add(cone(at(0.2, 0, 0.34), at(0.76, 0, 0.29), radius * 0.91, radius * 0.73), raw, bone);
        piston(m, at(0.21, -0.42, 1.13), at(0.75, -0.5, 1.1), bone, 0.014);
        port(m, at(0.31, 0.34, 1.16), [s * 0.32, 0, 1], bone, 0.019, true);
        piston(m, at(0.35, 0.34, 1.23), at(0.73, 0.44, 1.05), bone, 0.013);
      }
      for (const t of [0.19, 0.78]) {
        m.add(torus(mix(a, z, t), axis, radius * (1 - (1 - taper) * t), 0.011), metal, bone, { rigid: true });
      }
      piston(m, at(0.16, 0.9, 0.38), at(0.82, 0.93, 0.32), bone, 0.015 * q);
      piston(m, at(0.18, 0.45, -0.96), at(0.8, 0.6, -0.88), bone, 0.012 * q);
      bloodLine(m, [at(0.2, -0.2, 1.2), at(0.46, -0.08, 1.32), at(0.79, 0.1, 1.12)], bone, 0.009 * q);
      if (!muscle) {
        const hub = at(0.02, 0.95, 0);
        port(m, hub, [s, 0, 0], bone, 0.028 * q);
        m.add(ellipsoid(add(hub, [s * 0.014, 0, 0]), [0.006, 0.011, 0.011]), redGlow(0.85), bone, { rigid: true });
        piston(m, at(0.14, 0.2, 0.95), at(0.8, 0.47, 0.92), bone, 0.012);
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    const y = 1.48 - i * 0.052;
    const z = b.back(y);
    const bone = y > 1.23 ? B.chest : B.spine;
    m.add(plateBox([0, y, z], [0.035, 0.022, 0.026], [0, 0, 0], 0.009), metal, bone, { rigid: true });
    m.add(cyl([0, y, z - 0.02], [0, y, z - 0.029], 0.008, 0.002), redGlow(0.72), bone, { rigid: true });
  }
}

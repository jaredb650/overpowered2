/**
 * The dust of a storey of a tall building coming down: a front that rolls out low from under it, a boil that stands up over it, and
 * what hangs there afterwards. Booked whole on the frame it lands and run by the GPU, in the heavy missile's own layer: the thousand
 * small puffs of glass and chips the same landing makes would push it out of the shared one (docs/notes/fx.md).
 */
import type * as THREE from 'three';
import { clamp, rand, TAU } from '../../core/math';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';

/** Puffs one landing books at weight 1 on High. A tower is nine or ten of them, in a ring of 2000. */
export const COLLAPSE = { front: 16, boil: 14, hang: 5 } as const;
/** Plaster and concrete, near enough grey that it belongs to a blue night and a gold afternoon alike. */
const PALE = hot(0xc2bcb1, 0.9), DUN = hot(0xa39d93, 0.9), DARK = hot(0x807a72, 0.9);

/**
 * `weight` is about 0.5 to 1.5; `way` (level, its length is metres a second) is where the thing was going as it hit. `air`: there is no floor
 * under it for the front to roll along, as where a storey is crushed half way up.
 */
export function collapse(core: FxCore, at: THREE.Vector3, weight = 1, way?: THREE.Vector3, air = false): void {
  const quality = core.ctx.render.qualityLevel ?? 2, k = (quality === 0 ? 0.45 : quality === 1 ? 0.7 : 1) * clamp(weight, 0.4, 1.5);
  const n = (count: number) => Math.max(1, Math.round(count * k)), big = Math.sqrt(clamp(weight, 0.4, 1.5));
  const { x, y, z } = at, s = core.heavySmoke, b = core.birth, wx = (way?.x ?? 0) * 0.5, wz = (way?.z ?? 0) * 0.5;
  const hang = n(COLLAPSE.hang), boil = n(COLLAPSE.boil * (air ? 1.6 : 1)), front = air ? 0 : n(COLLAPSE.front);
  for (let i = 0; i < hang; i++) {
    s.begin(PALE, 0.34, b + rand(0.5, 1.6), rand(7, 11), rand(8, 11) * big, rand(15, 20) * big, 0.6, 0.12, 0.7, SmokeMode.Soot);
    s.add(x + rand(-9, 9), y + rand(4, 11), z + rand(-9, 9), rand(-1.2, 1.2) + wx * 0.1, rand(0.3, 1.1), rand(-1.2, 1.2) + wz * 0.1, rand(-0.12, 0.12));
  }
  for (let i = 0; i < boil; i++) {
    const a = rand(0, TAU), r = rand(0.5, air ? 11 : 6.5), size = rand(4.5, 7.5) * big, up = (air ? rand(-3, 7) : rand(7, 19)) * big;
    s.begin(i % 3 === 0 ? DARK : i % 3 === 1 ? DUN : PALE, rand(0.62, 0.82), b + rand(0, 0.3), rand(4.5, 7.5), size * 0.45, size * 1.5, 1.15, -0.25, 0.42, SmokeMode.Soot);
    s.add(x + Math.cos(a) * r, y + rand(0.5, 3), z + Math.sin(a) * r, Math.cos(a) * r * 0.9 + wx, up, Math.sin(a) * r * 0.9 + wz, rand(-0.35, 0.35));
  }
  for (let i = 0; i < front; i++) {
    const a = ((i + rand(-0.35, 0.35)) / front) * TAU, c = Math.cos(a), d = Math.sin(a), size = rand(3.8, 6.6) * big, out = rand(17, 34) * big;
    s.begin(i % 3 === 0 ? DARK : i % 3 === 1 ? DUN : PALE, rand(0.6, 0.8), b + rand(0.02, 0.2), rand(3.6, 6.4), size * 0.4, size * 1.25, 1.25, 0.1, 0.4, SmokeMode.Soot);
    s.add(x + c * 4, y + size * 0.3, z + d * 4, c * out + wx, rand(0.6, 3.4), d * out + wz, rand(-0.5, 0.5));
  }
}

import type { Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import type { BloodLayer } from './layers/blood';
import { BLOOD_TONE } from './palette';
import type { Stain } from './stains';

/** A tight crown where a heavy strand actually lands. The returning beads
 * share the original floor and instance ring. They never book more stains. */
export class Splashback {
  private credit = 3;
  private refillAt = 0;
  private lastAt = -1;
  private x = 0;
  private y = 0;
  private z = 0;

  constructor(private readonly render: Ctx['render'], private readonly blood: BloodLayer) {}

  clear(): void {
    this.credit = 3;
    this.refillAt = 0;
    this.lastAt = -1;
  }

  readonly land = (now: number, stain: Readonly<Stain>): void => {
    const { position: p, normal: n, velocity: v, size } = stain;
    if (size < 0.105 || now - stain.at > 0.095 || n.y < -0.1) return;
    const into = -v.dot(n);
    if (into < 2.15) return;
    const eye = this.render.camera?.position;
    if (!eye) return;
    const cheap = this.render.qualityLevel === 0 || !!this.render.dynamicResolution?.starved;
    const distSq = eye.distanceToSquared(p);
    if (distSq > (cheap ? 25 : 90) || distSq > 900 * size * size) return;
    // A volley crossing the same small patch reads as a single splash.
    if (now - this.lastAt < 0.055 && (p.x - this.x) ** 2 + (p.y - this.y) ** 2 + (p.z - this.z) ** 2 < 0.0196) return;
    this.credit = Math.min(cheap ? 1 : 3, this.credit + Math.max(0, now - this.refillAt) * (cheap ? 7 : 16));
    this.refillAt = now;
    if (this.credit < 1) return;
    this.credit--;
    this.lastAt = now;
    this.x = p.x; this.y = p.y; this.z = p.z;

    const floor = n.y > 0.98;
    const k = clamp((into - 2.15) * 0.078 + (size - 0.10) * 0.95);
    const count = cheap ? 3 : 4 + Math.round(k * 4);
    // Choose two perpendicular axes on the surface. Add the incoming
    // tangential component back so skimming drops carry along the surface.
    const inv = floor ? 1 / Math.hypot(n.y, n.z) : 1 / Math.hypot(n.x, n.z);
    const ax = floor ? 0 : n.z * inv, ay = floor ? -n.z * inv : 0, az = floor ? n.y * inv : -n.x * inv;
    const bx = n.y * az - n.z * ay, by = n.z * ax - n.x * az, bz = n.x * ay - n.y * ax;
    const tx = v.x + n.x * into, ty = v.y + n.y * into, tz = v.z + n.z * into;
    const slide = Math.min(0.18, 1.3 / Math.max(1, Math.hypot(tx, ty, tz)));
    // Both the source and the seed are local. No random draw is taken from play.
    const phase = Math.abs(p.x * 3.31 + p.y * 9.17 + p.z * 5.13 + stain.at * 7.19);
    const blood = this.blood.begin(stain.at, floor ? p.y : stain.floor, null, BLOOD_TONE.wound);
    for (let i = 0; i < count; i++) {
      const seed = (phase + i * 0.618034) % 1;
      const angle = phase + i * 2.39996;
      const across = (0.46 + 1.18 * k) * (1.18 - 0.64 * seed);
      const a = Math.cos(angle) * across, b = Math.sin(angle) * across;
      const out = (floor ? 0.87 + 1.28 * k : 0.48 + 0.88 * k) * (0.68 + seed * 0.58);
      // Alternate longer, thicker fingers with short satellite drops. The
      // shader contracts the trail with age. Keep the same trajectory.
      const finger = i % 3 === 0;
      const width = (0.004 + 0.0062 * k) * ((finger ? 1.56 : 1.11) - 0.4 * seed);
      blood.add(p.x + n.x * 0.004, p.y + n.y * 0.004, p.z + n.z * 0.004,
        n.x * out + tx * slide + ax * a + bx * b,
        n.y * out + ty * slide + ay * a + by * b,
        n.z * out + tz * slide + az * a + bz * b,
        width, finger ? 0.083 : 0.03, 1.35 + seed, i * 0.002, floor ? 0.36 : 0.19, finger ? 0.51 + 0.23 * seed : seed);
    }
  };
}

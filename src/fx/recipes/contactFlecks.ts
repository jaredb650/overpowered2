import { Vector3 } from 'three';
import type { WoundHit } from '../../core/contracts';
import { Gore6 } from '../../core/gore6';
import { heatEnabled } from '../../characters/anatomy/heat';
import { Family } from '../../gore/damageFamily';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import type { ChipShape } from '../layers/chips';
import { SmokeMode } from '../layers/smoke';

const fibre = hot(0xd1a88c), ash = hot(0x412f29), clay = hot(0x805449), rubber = hot(0x342830);
const torn = hot(0x93372a), grit = hot(0x937965), ember = hot(0xff5015, 2.5), arc = hot(0x5bddff, 2.7);
const vapour = hot(0xc1e6ff), glass = hot(0x538fbf), scale = hot(0x9f9080);
const n = new Vector3(), t = new Vector3(), b = new Vector3(), p = new Vector3(), v = new Vector3();
const pieces = [0, 2, 8, 3, 5, 7, 11, 6, 7, 10] as const;
export const MAX_FLECKS = 56;

/** Existing GPU rings handle the flight, lifespan and hit-stop. Limit
 * simultaneous releases separately so a distant volley leaves room for
 * a close contact. No gameplay RNG, world queries or references to bodies. */
export class ContactFlecks {
  private frame = -Infinity;
  private used = 0;
  private seed = 0;
  private roll(): number {
    return (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  cast(fx: FxCore, hit: WoundHit): void {
    const f = hit.family, now = fx.now;
    if (!f || hit.dir.lengthSq() < 0.1 || hit.radius <= 0) return;
    const distance = fx.ctx.player.eye.distanceToSquared(hit.point);
    if (distance > 24 * 24) return;
    if (this.frame !== now) { this.frame = now; this.used = 0; }
    const close = distance < 8 * 8;
    const local = Gore6.identity && f >= Family.blast && (f !== Family.heat || heatEnabled());
    const detail = fx.ctx.render?.qualityLevel !== 0 && !fx.ctx.render?.dynamicResolution?.starved;
    const max = local ? (detail ? (f === Family.blast ? 6 : 4) : 2) : pieces[f];
    const count = Math.min(close ? max : Math.ceil(max * 0.45), (close ? MAX_FLECKS : 22) - this.used);
    if (count < 1) return;
    this.used += count;
    const at = hit.point;
    this.seed = (at.x * 37253 ^ at.y * 97157 ^ at.z * 32013 ^ now * 7841 ^ f * 7043) >>> 0;
    n.copy(hit.dir).normalize().negate();
    t.copy(hit.along ?? hit.travel ?? n);
    t.addScaledVector(n, -t.dot(n));
    if (t.lengthSq() < 0.005) {
      if (Math.abs(n.y) < 0.92) t.set(0, 1, 0);
      else t.set(1, 0, 0);
      t.addScaledVector(n, -t.dot(n));
    }
    t.normalize();
    b.crossVectors(n, t);
    const radius = Math.min(0.12, hit.radius);
    for (let i = 0; i < count; i++) {
      const x = this.roll(), y = this.roll(), z = this.roll();
      const angle = (i + x * 0.61) / count * 6.2831853;
      const u = Math.cos(angle), w = Math.sin(angle);
      const radiusAt = radius * (0.61 + 0.46 * y);
      p.copy(at).addScaledVector(n, 0.008).addScaledVector(t, u * radiusAt).addScaledVector(b, w * radiusAt);
      v.copy(n).multiplyScalar(0.17 + 0.7 * x);
      let shape: ChipShape = 'shard', color = fibre;
      let life = 0.14 + z * 0.07, delay = 0.017, size = 0.005 + x * 0.004, gravity = -11;
      if (local) {
        // Follow the same sequence as the surface. Use the existing
        // rings and the local seed, including the mist atlas rotation.
        if (f === Family.energy) {
          if (detail && fx.smoke && i < 2) {
            fx.smoke.begin(vapour, 0.37, now + 0.041 + i * 0.125, 0.44 + y * 0.22,
              0.012, 0.096 + z * 0.056, 4.6, 1.54, 0.44, SmokeMode.Vapour)
              .add(p.x,p.y,p.z,v.x * 0.4,0.27 + v.y * 0.37,v.z * 0.4,1.6 * u,z * 6.2832);
            continue;
          }
          color = i % 2 ? glass : vapour;
          delay += x * 0.09;
          size *= 0.67;
          v.addScaledVector(t, u * 0.83).addScaledVector(b, w * 0.83);
        } else if (f === Family.heat) {
          // Lift one plate at a time, black side up, after the fold crests.
          shape = 'plate';
          color = i % 2 ? ash : scale;
          delay += 0.082 + 0.077 * i;
          life += 0.24;
          v.multiplyScalar(0.32).addScaledVector(b, w * 0.14).y += 0.45;
          gravity = -2.8;
        } else if (f === Family.vehicle) {
          // Rubber and lifted fibres part to either side of the rub.
          const side = i % 2 ? 1 : -1;
          p.copy(at).addScaledVector(n, 0.008).addScaledVector(t, radius * (x * 1.68 - 0.71))
            .addScaledVector(b, side * radius * 0.61);
          color = i % 2 ? rubber : grit;
          delay += 0.063 * x;
          size *= 0.75;
          v.multiplyScalar(0.6).addScaledVector(t, 0.95).addScaledVector(b, side * 0.43);
        } else {
          shape = 'plate';
          color = i % 3 ? ash : fibre;
          v.addScaledVector(t, u * 1.48).addScaledVector(b, w * 1.48);
          delay += 0.053 * y;
          life += 0.07;
        }
      } else switch (f) {
        case Family.rapid:
          v.addScaledVector(b, w * 0.66);
          color = i ? clay : fibre;
          life *= 0.7;
          break;
        case Family.heavy:
          shape = i % 3 ? 'shard' : 'plate';
          color = i % 3 ? torn : fibre;
          v.addScaledVector(n, y * 1.4).addScaledVector(t, u * 1.5).addScaledVector(b, w * 1.5);
          delay += i % 3 ? 0 : 0.041;
          size *= 2.1;
          life += 0.21;
          break;
        case Family.spread:
          v.addScaledVector(b, w * 1.9).addScaledVector(t, u * 1.3);
          delay += 0.026 * y;
          color = i === 0 ? fibre : torn;
          break;
        case Family.blunt:
          shape = 'gem';
          color = grit;
          v.addScaledVector(b, w * 0.85).addScaledVector(t, u * 0.62);
          delay += z * 0.04;
          gravity = -4;
          break;
        case Family.edge: {
          const step = (i + x * 0.36) / count;
          p.copy(at).addScaledVector(t, (step - 0.5) * (hit.length ?? 0) * 1.72).addScaledVector(n, 0.011);
          v.addScaledVector(t, 1.7).addScaledVector(b, (y - 0.5) * 0.44);
          delay += step * 0.069;
          color = i % 2 ? torn : fibre;
          break;
        }
        case Family.blast:
          v.addScaledVector(n, z * 1.5).addScaledVector(t, u * 2.2).addScaledVector(b, w * 2.2);
          color = i % 3 ? ash : ember;
          shape = 'plate';
          size *= 1.6;
          life += 0.16;
          break;
        case Family.heat:
          if (i % 2) {
            fx.streaks.begin(ember, now + 0.04 * i, 0.37 + y * 0.3, -0.18, -1e6, 0.014, 0.034, 1.21, 0.043)
              .add(p.x, p.y, p.z, v.x * 0.3, 0.87 + x * 0.52, v.z * 0.3, 0.0025);
            continue;
          }
          color = ash;
          shape = 'plate';
          v.multiplyScalar(0.39).y += 0.4;
          gravity = -3.1;
          delay += 0.053 * i;
          life += 0.3;
          break;
        case Family.energy:
          v.addScaledVector(t, u * 2.7).addScaledVector(b, w * 2.7);
          fx.streaks.begin(arc, now + 0.004 + (i % 2) * 0.059, 0.13, -2, -1e6, 0.038, 0.105, 6)
            .add(p.x, p.y, p.z, v.x, v.y, v.z, 0.003 + x * 0.002);
          continue;
        case Family.vehicle:
          p.addScaledVector(t, (x - 0.5) * 0.13);
          v.addScaledVector(t, 0.7 + x * 2.3).addScaledVector(b, (i % 2 ? 1 : -1) * 0.58);
          color = i % 3 ? rubber : grit;
          shape = 'cube';
          delay += x * 0.072;
          size *= 1.8;
          life += 0.14;
          break;
      }
      fx.chips.begin(shape, color, now + delay, life, gravity, -1e6, 0, 0, 0.3)
        .add(p.x, p.y, p.z, v.x, v.y, v.z, size, u * 23, w * 29, x * 37);
    }
  }
}

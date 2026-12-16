import { Vector3 } from 'three';
import { Gore6 } from '../../core/gore6';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import { heatEnabled } from './heat';
import { WoundKind, WoundRegion, WOUND_TEXELS } from './wounds';

const axis = new Vector3(), across = new Vector3(), along = new Vector3();
const link = new Vector3();

/**
 * One extra vec4 per drawn wound. The original three texels still drive every
 * hole, strain rule and opening. xy rotates a tangent in the bind surface,
 * z is family + local repeat stage in eighths, w is the world clock at impact.
 * The low byte of z * 2048 is spare. Bits 0..2 keep previous char, glass
 * and physical damage. Bits 3..7 give a connecting seam length in 4 mm
 * intervals. On a physical blade, which has no energy seam, bit 7
 * records the travelling release. Slot moves preserve all bits exactly.
 * A repeat needs a nearby mark facing the same way on the same sheet. Looking
 * at the drawn slots also works for non-cutting impacts and dispersed pellets.
 */
export function imprint(mark: Float32Array, data: Float32Array, first: number, count: number, slot: number,
                        family: DamageFamily, now: number, travel?: Vector3): void {
  const step = WOUND_TEXELS * 4, h = first + step * slot, target = slot * 4;
  // Secondary paint can merge into the original slot. It carries no new
  // contact and must not erase the existing family or reset its clock.
  // Removal and reset already zero the append target.
  if (!family) return;
  axis.fromArray(data, h + 8).normalize();
  if (axis.lengthSq() < 0.5) {
    mark.fill(0, target, target + 4);
    return;
  }
  const x = data[h]!, y = data[h + 1]!, z = data[h + 2]!;
  const regions = (data[h + 11]! >> 3) & WoundRegion.all;
  const reach = family === Family.spread ? 0.095 : family === Family.rapid ? 0.058 : 0.075;
  const material = Gore6.identity && family >= Family.blast && (family !== Family.heat || heatEnabled());
  const chips = Gore6.identity && family < Family.blast && (data[h + 11]! & 7) <= WoundKind.gash;
  let stage = 0, history = 0, seam = 0;
  let nearest = Infinity;
  for (let i = 0; i < count; i++) {
    const tag = mark[i * 4 + 2]!;
    const prior = Math.floor(tag);
    const chip = chips && (prior === Family.energy || (prior === Family.heat && heatEnabled()));
    if (!prior || (!material && prior !== family && !chip)) continue;
    const o = first + step * i;
    if (!((data[o + 11]! >> 3) & regions)) continue;
    const dx = data[o]! - x, dy = data[o + 1]! - y, dz = data[o + 2]! - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const arc = material && family === Family.energy && prior === family && i !== slot;
    if (d2 > (arc ? 0.117 ** 2 : reach * reach) || Math.abs(dx * axis.x + dy * axis.y + dz * axis.z) > 0.006 + 0.27 * Math.sqrt(d2)) continue;
    if (along.fromArray(data, o + 8).normalize().dot(axis) < 0.68) continue;
    if (chip) {
      // A later break knocks pieces off the older brittle surface. Keep
      // its stage, age and seam so the older contact does not light up.
      mark[i * 4 + 2] = ((tag * 2048) | 4) / 2048;
      continue;
    }
    if (material) {
      const kind = data[o + 11]! & 7;
      if (i === slot) history |= (tag * 2048) & 7;
      if (prior === Family.heat && kind === WoundKind.burn && family !== prior && heatEnabled()) history |= 1;
      if (prior === Family.energy && family !== prior) history |= 2;
      if (prior < Family.blast && kind <= WoundKind.gash) history |= 4;
      if (arc && d2 > 0.016 ** 2 && d2 < nearest && d2 < Math.min(data[h + 7]! * 3.3,data[h + 3]!) ** 2) {
        nearest = d2;
        link.set(dx, dy, dz);
        seam = Math.min(31, Math.round(Math.sqrt(d2) * 250));
      }
    }
    if (prior !== family) continue;
    // One blast delivers several fragments plus a wide scorch on one tick.
    const advance = material && family === Family.blast && mark[i * 4 + 3] === Math.fround(now) ? 0 : 1;
    stage = Math.max(stage, Math.floor((tag - family) * 8) + advance);
    if (!material && !chips && stage >= 3) break;
  }
  // Same tangent frame as the shader. A square hit has no preferred shear.
  if (Math.abs(axis.y) < 0.9) along.set(0, 1, 0);
  else along.set(1, 0, 0);
  across.crossVectors(axis, along).normalize();
  along.crossVectors(axis, across);
  const dir = seam ? link : travel;
  const tx = dir?.dot(across) ?? 0, ty = dir?.dot(along) ?? 0;
  const len = Math.hypot(tx, ty);
  const phase = family === Family.vehicle ? Math.PI / 2 : x * 83 + y * 31 + z * 103;
  const directed = seam || len > 0.075;
  // The same shrivelling flake keeps its orientation on a merged burn.
  if (!material || family !== Family.heat || Math.floor(mark[target + 2]!) !== Family.heat) {
    mark[target] = directed ? tx / len : Math.cos(phase);
    mark[target + 1] = directed ? ty / len : Math.sin(phase);
  }
  mark[target + 2] = family + Math.min(3, stage) / 8 + ((seam << 3) | history) / 2048;
  mark[target + 3] = now;
}

import { Vector3 } from 'three';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import { WoundRegion, WOUND_TEXELS } from './wounds';

const axis = new Vector3(), across = new Vector3(), along = new Vector3();

/**
 * One extra vec4 per drawn wound. The original three texels still drive every
 * hole, strain rule and opening. xy rotates a tangent in the bind surface,
 * z is family + local repeat stage in eighths, w is the world clock at impact.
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
  let stage = 0;
  for (let i = 0; i < count; i++) {
    const tag = mark[i * 4 + 2]!;
    if (Math.floor(tag) !== family) continue;
    const o = first + step * i;
    if (!((data[o + 11]! >> 3) & regions)) continue;
    const dx = data[o]! - x, dy = data[o + 1]! - y, dz = data[o + 2]! - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > reach * reach || Math.abs(dx * axis.x + dy * axis.y + dz * axis.z) > 0.006 + 0.27 * Math.sqrt(d2)) continue;
    if (along.fromArray(data, o + 8).normalize().dot(axis) < 0.68) continue;
    stage = Math.max(stage, (tag - family) * 8 + 1);
    if (stage >= 3) break;
  }
  // Same tangent frame as the shader. A square hit has no preferred shear.
  if (Math.abs(axis.y) < 0.9) along.set(0, 1, 0);
  else along.set(1, 0, 0);
  across.crossVectors(axis, along).normalize();
  along.crossVectors(axis, across);
  const tx = travel?.dot(across) ?? 0, ty = travel?.dot(along) ?? 0;
  const len = Math.hypot(tx, ty);
  const phase = family === Family.vehicle ? Math.PI / 2 : x * 83 + y * 31 + z * 103;
  mark[target] = len > 0.075 ? tx / len : Math.cos(phase);
  mark[target + 1] = len > 0.075 ? ty / len : Math.sin(phase);
  mark[target + 2] = family + Math.min(3, stage) / 8;
  mark[target + 3] = now;
}

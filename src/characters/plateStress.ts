import type { BufferGeometry, Object3D, Vector3 } from 'three';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';

/** Movable coating belongs only to the live plate and its small pool.
 * Its children cannot be shared with a slice, limb or distant body. */
export const finishPieces = new WeakSet<Object3D>();

export function cloneGear<T extends Object3D>(gear: T): T {
  if (!gear.userData.deformed || !gear.children.length) return gear.clone();
  // Match Three's depth-first copy, including its random UUID draws.
  const copy = gear.clone(false);
  for (const child of gear.children) if (!finishPieces.has(child)) copy.add(child.clone());
  return copy;
}

export function crackFinishEnabled(): boolean {
  return Gore4.anatomy && DevFlags.armourMarks && DevFlags.plateWear;
}

/** Same decoding as vPlateLoad. Dirt and ordinary prop UVs carry no stress. */
export function plateLoad(y: number): number {
  return Math.max(0, -2 - y);
}

/** Only armorShell uses the otherwise empty second UV component as a strain field.
 * Negative values reserve ordinary UVs for lenses and borrowed prop materials.
 * The field belongs to the existing deformed copy, never to a shared template. */
export function stressFinish(g: BufferGeometry, at: Vector3, normal: Vector3, span: number, force: number): void {
  if (!crackFinishEnabled() || !g.userData.shellFinish) return;
  const p = g.attributes.position!, uv = g.attributes.uv!;
  const radius = Math.min(0.173, Math.max(0.067, span * (0.26 + force * 0.14)));
  const scale = 1 / (radius * radius);
  let changed = false;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) - at.x, y = p.getY(i) - at.y, z = p.getZ(i) - at.z;
    const gap = x * normal.x + y * normal.y + z * normal.z;
    const rr = (x * x + y * y + z * z + 3.1 * gap * gap) * scale;
    if (rr >= 1) continue;
    // Old chips collect along the strip between overlapping dents.
    const stress = plateLoad(uv.getY(i));
    const amount = (1 - rr) * (1 - rr) * (0.49 + force * 0.64);
    uv.setY(i, -2 - Math.min(1.9, stress + amount));
    changed = true;
  }
  if (changed) uv.needsUpdate = true;
}

/** A stable set of irregular cells on the rolled metal. The closest two
 * borders form the split. Strain propagates along the grain before flakes
 * lift. Derivatives go outside the branch so subpixel coverage is stable. */
export const PLATE_CRACK = /* glsl */ `
float plateScale = max(fwidth(plateUV.x), fwidth(plateUV.y));
if (vPlateLoad > 0.075 && plateScale < 0.011) {
  vec2 p = vec2(vPlate.x + vPlate.z * 0.43, vPlate.y - vPlate.z * 0.57) * vec2(25.0, 37.5);
  p.x += 0.38 * p.y;
  p += (grain.rb - 0.5) * 0.25 + (mottle.ga - 0.5) * 0.46;
  vec2 cell = floor(p), f = fract(p);
  float nearSite = 8.0, secondSite = 8.0, flake = 0.0;
  for (int k = 0; k < 9; ++k) {
    vec2 j = vec2(k % 3 - 1, k / 3 - 1);
    vec3 h = fract((cell.xyx + j.xyx) * vec3(0.1053, 0.1123, 0.1177));
    h += dot(h, h.yzx + 33.33);
    vec2 r = fract((h.xx + h.yz) * h.zy);
    vec2 delta = j + 0.11 + r * 0.78 - f;
    float d = dot(delta, delta);
    if (d < nearSite) {
      secondSite = nearSite;
      nearSite = d;
      flake = r.x;
    } else secondSite = min(secondSite, d);
  }
  float a = clamp(plateScale * 28.0, 0.018, 0.22);
  float gap = sqrt(secondSite) - sqrt(nearSite);
  float stress = vPlateLoad * (0.75 + 0.44 * mottle.r) + (grain.b - 0.5) * 0.12;
  float reach = smoothstep(0.23, 0.65, stress + (mottle.b - 0.48) * 0.3) * (1.0 - smoothstep(0.0025, 0.011, plateScale));
  float width = 0.021 + 0.056 * min(stress, 1.3);
  float split = 1.0 - smoothstep(width - a, width + a, gap);
  float lip = 1.0 - smoothstep(0.0, 0.049 + a, abs(gap - width - 0.067));
  // Interrupted splits advance in the exposed paint, ending at intact islands.
  split *= smoothstep(0.25, 0.62, grain.b + 0.25 * stress - 0.16 * flake);
  float chip = smoothstep(0.53, 0.78, stress + 0.72 * (flake - 0.46) + 0.26 * (grain.r - 0.5));
  float edge = smoothstep(0.41, 0.91, flake * grain.b * 1.19 + 0.16 * grain.r) * reach * lip;
  vec3 raw = vec3(0.056, 0.067, 0.086) * (0.41 + grain.r) * (0.28 + 0.61 * flake);
  diffuseColor.rgb = mix(diffuseColor.rgb, raw, chip * reach);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.31, 0.36), edge);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004, 0.004, 0.006), reach * split);
  wear = mix(wear, 1.0, max(edge, 0.64 * chip * reach));
}
`;

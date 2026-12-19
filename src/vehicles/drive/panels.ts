import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { clamp } from '../../core/math';

// Ownership follows the hull through hijack, destruction and a subsequent track pass.
// A pristine vehicle still uses only the fleet's shared geometry.
interface Panel {
  original: THREE.BufferGeometry;
  rest: Float32Array;
}
const panels = new WeakMap<THREE.Mesh, Panel>();
// One immutable rest shape per fleet mesh. It is never uploaded to the GPU.
const refined = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Large faces on a door, hood or truck bed can be just two triangles. Bisect long
 * edges so a dent between the four corners actually shows up. Both faces of a seam
 * split at the same midpoint, including their UV and paint attributes. */
function refine(original: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = original.index ? original.toNonIndexed() : original;
  const pos = src.getAttribute('position');
  const limit = 0.52 ** 2;
  const attrs = Object.entries(src.attributes);
  const values = attrs.map(([, a]) => Array.from(a.array));
  const coords = values[attrs.findIndex(([name]) => name === 'position')];
  const order: number[] = [];
  function distance(a: number, b: number) {
    a *= 3;
    b *= 3;
    return (coords[a] - coords[b]) ** 2 + (coords[a + 1] - coords[b + 1]) ** 2 + (coords[a + 2] - coords[b + 2]) ** 2;
  }
  function split(a: number, b: number, c: number, depth: number) {
    const ab = distance(a, b), bc = distance(b, c), ca = distance(c, a);
    if (depth >= 9 || Math.max(ab, bc, ca) <= limit) {
      order.push(a, b, c);
      return;
    }
    if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
    else if (ca > ab) [a, b, c] = [c, a, b];
    const mid = coords.length / 3;
    for (let i = 0; i < attrs.length; i++) {
      const n = attrs[i][1].itemSize, data = values[i];
      for (let k = 0; k < n; k++) data.push((data[a * n + k] + data[b * n + k]) * 0.5);
    }
    split(a, mid, c, depth + 1);
    split(mid, b, c, depth + 1);
  }
  for (let i = 0; i < pos.count; i += 3) split(i, i + 1, i + 2, 0);
  if (order.length === pos.count) return src;
  const g = new THREE.BufferGeometry();
  for (let i = 0; i < attrs.length; i++) {
    const [name, attr] = attrs[i], n = attr.itemSize;
    const dst = new Float32Array(order.length * n);
    for (let j = 0; j < order.length; j++) {
      for (let k = 0; k < n; k++) dst[j * n + k] = values[i][order[j] * n + k];
    }
    g.setAttribute(name, new THREE.BufferAttribute(dst, n));
  }
  return g;
}

export function ownPanel(ctx: Ctx, mesh: THREE.Mesh): Panel {
  const old = panels.get(mesh);
  if (old) return old;
  const original = mesh.geometry;
  ctx.render?.unregisterBatchedProp?.(mesh);
  let template = refined.get(original);
  if (!template) {
    template = refine(original);
    refined.set(original, template);
  }
  mesh.geometry = template.clone();
  const panel = { original, rest: template.getAttribute('position').array as Float32Array };
  panels.set(mesh, panel);
  return panel;
}

export function releasePanels(root: THREE.Object3D): void {
  root.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const panel = panels.get(obj);
    if (!panel) return;
    obj.geometry.dispose();
    obj.geometry = panel.original;
    panels.delete(obj);
  });
}

export function updatePanel(g: THREE.BufferGeometry): void {
  const { position, normal, color } = g.attributes;
  position.needsUpdate = true;
  if (color) color.needsUpdate = true;
  // Refined panels are unconnected triangles. Keep Three's general path for other layouts.
  if (g.index || g.morphAttributes.position || !normal || position.count !== normal.count || position.count % 3 !== 0
    || !(position instanceof THREE.BufferAttribute) || !(normal instanceof THREE.BufferAttribute)
    || position.itemSize !== 3 || normal.itemSize !== 3
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)) {
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return;
  }

  // Compute each face normal once and gather the box in the same pass. Three stores
  // the cross product in the float attribute before normalizing, hence the frounds.
  const p = position.array, n = normal.array;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i], ay = p[i + 1], az = p[i + 2];
    const bx = p[i + 3], by = p[i + 4], bz = p[i + 5];
    const cx = p[i + 6], cy = p[i + 7], cz = p[i + 8];
    x0 = Math.min(x0, ax, bx, cx); y0 = Math.min(y0, ay, by, cy); z0 = Math.min(z0, az, bz, cz);
    x1 = Math.max(x1, ax, bx, cx); y1 = Math.max(y1, ay, by, cy); z1 = Math.max(z1, az, bz, cz);
    const nx = Math.fround((cy - by) * (az - bz) - (cz - bz) * (ay - by));
    const ny = Math.fround((cz - bz) * (ax - bx) - (cx - bx) * (az - bz));
    const nz = Math.fround((cx - bx) * (ay - by) - (cy - by) * (ax - bx));
    const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    n[i] = n[i + 3] = n[i + 6] = nx * inv;
    n[i + 1] = n[i + 4] = n[i + 7] = ny * inv;
    n[i + 2] = n[i + 5] = n[i + 8] = nz * inv;
  }
  normal.needsUpdate = true;
  const box = g.boundingBox ??= new THREE.Box3();
  box.min.set(x0, y0, z0);
  box.max.set(x1, y1, z1);
  const sphere = g.boundingSphere ??= new THREE.Sphere();
  const center = box.getCenter(sphere.center);
  let radiusSq = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = center.x - p[i], y = center.y - p[i + 1], z = center.z - p[i + 2];
    radiusSq = Math.max(radiusSq, x * x + y * y + z * z);
  }
  sphere.radius = Math.sqrt(radiusSq);
}

interface Shell {
  root: THREE.Object3D;
  body: THREE.Object3D;
  turret: THREE.Object3D | null;
  subTurret?: THREE.Object3D | null;
  riders?: readonly { root: THREE.Object3D }[];
  steered?: readonly THREE.Object3D[];
  wheelsFront?: readonly THREE.Object3D[];
  wheelsRear?: readonly THREE.Object3D[];
}

const up = new THREE.Vector3(0, 1, 0);

/** Project a distant blast onto the nearest skin. A direct hit retains its lateral
 * and vertical offsets, even on a rotated chassis. All displacement is bounded
 * against the undamaged panel, so later hits can still fold a different corner. */
export function dentHull(ctx: Ctx, model: Shell, hull: { halfWidth: number; halfLength: number },
  height: number, armored: boolean, point: THREE.Vector3, power: number, normal?: THREE.Vector3): void {
  if (power < 0.055 || !Number.isFinite(power)) return;
  const { root, body } = model;
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const hit = point.clone().applyMatrix4(inv);
  const w = hull.halfWidth, l = hull.halfLength;
  const axis = normal ? normal.clone().transformDirection(inv) : new THREE.Vector3(-hit.x, 0, -hit.z);
  if (axis.lengthSq() < 0.001) axis.set(0, hit.y > height ? -1 : 1, 0);
  axis.normalize();
  const scale = Math.max(1, Math.abs(hit.x) / w, Math.abs(hit.z) / l);
  hit.x /= scale;
  hit.z /= scale;
  hit.y = scale > 1.5 ? height * 0.48 : clamp(hit.y, height * 0.27, height * 0.86);
  const size = clamp(w, 0.65, 1.6);
  const strength = Math.min(power, 1.55);
  const radius = (0.56 + Math.sqrt(strength) * 0.88) * Math.sqrt(size);
  const maxDepth = (armored ? 0.15 : 0.55) * size;
  const depth = maxDepth * Math.min(strength * 0.72, 0.91);
  // Set the struck front wheel back in its arch. Leave its spin axis free for steering.
  if (!armored && strength > 0.36) {
    for (const wheel of model.wheelsFront ?? model.steered ?? []) {
      if (Math.abs(wheel.position.x) < 0.25 || wheel.parent !== root) continue;
      const d = wheel.position.distanceTo(hit);
      const buckle = strength * (1 - THREE.MathUtils.smoothstep(d, 0.45, radius + 0.35));
      if (buckle <= 0) continue;
      const sign = Math.sign(wheel.position.x);
      const camber = Math.min(0.36, Math.abs(wheel.rotation.z) + buckle * 0.24);
      const change = camber - Math.abs(wheel.rotation.z);
      wheel.rotation.order = 'YZX';
      wheel.rotation.z = sign * camber;
      wheel.position.x -= sign * change * 0.33;
      wheel.position.z -= change * 0.52;
    }
  }
  const p = new THREE.Vector3(), delta = new THREE.Vector3(), restPoint = new THREE.Vector3();
  const side = new THREE.Vector3().crossVectors(axis, up).normalize();
  const toHull = new THREE.Matrix4(), toMesh = new THREE.Matrix4();
  const box = new THREE.Box3();
  function bend(obj: THREE.Object3D): void {
    // Camera-hidden glazing still belongs to the shell.
    if (obj === model.turret || obj === model.subTurret || model.riders?.some(r => r.root === obj)
      || model.wheelsFront?.includes(obj) || model.wheelsRear?.includes(obj) || obj instanceof THREE.SkinnedMesh) return;
    for (const child of obj.children) bend(child);
    if (!(obj instanceof THREE.Mesh) || !obj.geometry.attributes.position) return;
    toHull.multiplyMatrices(inv, obj.matrixWorld);
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    if (box.copy(obj.geometry.boundingBox!).applyMatrix4(toHull).distanceToPoint(hit) > radius) return;
    const { rest } = ownPanel(ctx, obj);
    const { position, color } = obj.geometry.attributes;
    toMesh.copy(toHull).invert();
    const lamp = obj.material instanceof THREE.MeshBasicMaterial;
    let changed = false;
    for (let i = 0; i < position.count; i++) {
      restPoint.fromArray(rest, i * 3).applyMatrix4(toHull);
      delta.subVectors(restPoint, hit);
      const r = delta.lengthSq() / (radius * radius);
      if (r >= 1) continue;
      const across = delta.dot(side);
      const fold = Math.sin(across * 10 + delta.y * 4);
      const bowl = (1 - r) ** 2;
      const rim = Math.max(0, 1 - Math.abs(r - 0.54) * 4);
      const weight = bowl * (0.92 + 0.08 * fold) - rim * 0.13;
      p.fromBufferAttribute(position, i).applyMatrix4(toHull).sub(restPoint);
      p.addScaledVector(axis, weight * depth);
      p.y += (0.2 + 0.17 * fold) * bowl * depth;
      p.addScaledVector(side, across * depth * bowl * 0.36);
      p.clampLength(0, maxDepth).add(restPoint).applyMatrix4(toMesh);
      position.setXYZ(i, p.x, p.y, p.z);
      if (color) {
        const scuff = lamp && strength > 0.35 && r < 0.47 ? 1 : clamp((bowl + rim * 0.43) * strength * 0.67);
        const steel = rim > 0.65 ? 0.28 : 0.035;
        color.setXYZ(i, color.getX(i) * (1 - scuff) + steel * scuff,
          color.getY(i) * (1 - scuff) + steel * scuff, color.getZ(i) * (1 - scuff) + steel * scuff);
      }
      changed = true;
    }
    if (changed) updatePanel(obj.geometry);
  }
  bend(body);
}

import * as THREE from 'three';
import { ClothStrip, type Hem } from './garment';

/** A small spring per opening, shared by its free edges. Only the loose tips
 * need per-frame writes. The roots always follow their original skin weights. */
export interface LooseEdge {
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  hits: number;
  slot: number;
  start: number;
  end: number;
  hems?: Hem[];
}

interface Spring extends LooseEdge {
  strips?: ClothStrip[];
  last: THREE.Vector3;
  movement: THREE.Vector3;
  deflection: THREE.Vector3;
  velocity: THREE.Vector3;
  impulse: number;
  valid: boolean;
}

const moving = new WeakMap<THREE.SkinnedMesh, {
  mesh: THREE.SkinnedMesh;
  source: Float32Array;
  gain: Float32Array;
  springs: Spring[];
  at: number;
}>();

const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
const anchor = new THREE.Vector3(), motion = new THREE.Vector3(), local = new THREE.Vector3();
const velocityChange = new THREE.Vector3();

/** Keep the inertia of an already hanging lip when a later hit rebuilds
 * the mesh. Another hit in the same place excites it again. */
export function bindEdges(inside: THREE.SkinnedMesh, mesh?: THREE.SkinnedMesh, edges?: LooseEdge[], struck = -1): void {
  const prev = moving.get(inside);
  moving.delete(inside);
  if (!mesh || !edges?.length) return;
  const { position, aFibre, aTint } = mesh.geometry.attributes;
  const gain = new Float32Array(position!.count);
  const springs: Spring[] = [];
  for (const edge of edges) {
    let free = false;
    for (let i = edge.start; i < edge.end; i++) {
      const code = aTint!.getW(i) >> 3, t = aFibre!.getX(i);
      const factor = code === 1 || code === 2 ? 0.65 : code === 3 ? 1 : code >= 4 && code <= 6 ? 0.47 : 0;
      if (factor && t > 0) { gain[i] = factor * t * t; free = true; }
    }
    if (!free && !edge.hems?.length) continue;
    const old = prev?.springs.find(s => !springs.includes(s) && s.bone === edge.bone && s.normal.dot(edge.normal) > 0.6 &&
      s.centre.distanceToSquared(edge.centre) < 0.00045);
    const strips = edge.hems?.map(hem => {
      const oldStrip = old?.strips?.find(s => Math.cos(s.azimuth - hem.azimuth) > 0.91);
      const strip = oldStrip ?? new ClothStrip();
      strip.fit(hem, position!.array, !!oldStrip);
      return strip;
    });
    if (old) {
      if (edge.slot === struck && edge.hits > old.hits) old.impulse = 1;
      springs.push(Object.assign(old, edge, { strips }));
    } else {
      springs.push({ ...edge, strips, last: new THREE.Vector3(), movement: new THREE.Vector3(),
        deflection: new THREE.Vector3(), velocity: new THREE.Vector3(), impulse: +(edge.slot === struck), valid: false });
    }
  }
  if (!springs.length) return;
  (position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  moving.set(inside, { mesh, gain, source: new Float32Array(position!.array), springs, at: prev?.at ?? -1 });
}

export function stepEdges(inside: THREE.SkinnedMesh, now: number): void {
  const state = moving.get(inside);
  if (!state || state.at === now || !state.mesh.visible || !inside.visible) return;
  const gap = now - state.at;
  state.at = now;
  const dt = gap > 0 && gap < 0.12 ? gap : 1 / 60;
  const steps = Math.ceil(dt * 120), h = dt / steps;
  const { source, gain } = state;
  const p = state.mesh.geometry.attributes.position!;
  const matrices = inside.skeleton.boneMatrices!;
  let changed = false;
  for (const edge of state.springs) {
    if (edge.bone < 0 || edge.bone >= inside.skeleton.bones.length) continue;
    matrix.fromArray(matrices, edge.bone * 16);
    rotation.setFromRotationMatrix(matrix);
    anchor.copy(edge.centre).applyMatrix4(matrix);
    motion.subVectors(anchor, edge.last);
    const reset = !edge.valid || gap >= 0.12 || gap <= 0 || motion.lengthSq() > 0.36;
    if (reset) {
      edge.movement.setScalar(0);
      motion.setScalar(0);
      edge.deflection.set(0, -0.009, 0);
      edge.velocity.setScalar(0);
      edge.valid = true;
    }
    edge.last.copy(anchor);
    motion.multiplyScalar(1 / dt).clampLength(0, 7);
    const v = edge.velocity, x = edge.deflection;
    const impulse = edge.impulse > 0;
    if (edge.strips) velocityChange.subVectors(edge.movement, motion).multiplyScalar(0.38);
    v.addScaledVector(edge.movement, 0.24).addScaledVector(motion, -0.24);
    edge.movement.copy(motion);
    if (edge.impulse) {
      v.addScaledVector(local.copy(edge.normal).applyQuaternion(rotation), 0.49);
      edge.impulse = 0;
    }
    v.clampLength(0, 1.7);
    for (let j = 0; j < steps; j++) {
      v.addScaledVector(x, -490 * h);
      v.y -= 4.5 * h;
      v.multiplyScalar(1 - 12 * h);
      x.addScaledVector(v, h).clampLength(0, 0.031);
    }
    local.copy(x).applyQuaternion(rotation.invert());
    if (edge.strips) {
      for (const strip of edge.strips) {
        if (strip.step(p, edge.normal, rotation, velocityChange, reset, impulse, dt)) changed = true;
      }
    }
    // Keep an edge from folding all the way through its own attachment.
    local.addScaledVector(edge.normal, Math.max(0, -0.004 - edge.normal.dot(local)));
    for (let i = edge.start; i < edge.end; i++) {
      const k = gain[i]!;
      if (k === 0) continue;
      const a = source[3 * i]! + local.x * k, b = source[3 * i + 1]! + local.y * k, c = source[3 * i + 2]! + local.z * k;
      if (Math.abs(p.getX(i) - a) + Math.abs(p.getY(i) - b) + Math.abs(p.getZ(i) - c) < 0.000035) continue;
      p.setXYZ(i, a, b, c);
      changed = true;
    }
  }
  if (changed) p.needsUpdate = true;
}

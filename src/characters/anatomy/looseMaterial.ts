import * as THREE from 'three';
import { ClothStrip, type Hem } from './garment';
import type { DamageCell } from './damageMemory';
import { FibreMotion, fitContacts, stepFibres, type FibreContact, type FibreSpan } from './fibreMotion';

/** Roots keep their fitted skin weights. At close range each loose fold and
 * bundle has a centreline. The earlier shared spring remains for tissue4=0. */
export interface LooseEdge {
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  hits: number;
  slot: number;
  start: number;
  end: number;
  hems?: Hem[];
  cell?: DamageCell;
  spans?: FibreSpan[];
}

interface Spring extends LooseEdge {
  strips?: ClothStrip[];
  fibres?: FibreMotion[];
  contacts?: FibreContact[];
  last: THREE.Vector3;
  movement: THREE.Vector3;
  deflection: THREE.Vector3;
  velocity: THREE.Vector3;
  basis: THREE.Matrix3;
  turn: THREE.Matrix3;
  impulse: number;
  valid: boolean;
}

const moving = new WeakMap<THREE.SkinnedMesh, {
  mesh: THREE.SkinnedMesh;
  source: Float32Array;
  restNormals?: Float32Array;
  gain?: Float32Array;
  springs: Spring[];
  at: number;
}>();

const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), spin = new THREE.Matrix3();
const anchor = new THREE.Vector3(), motion = new THREE.Vector3(), local = new THREE.Vector3();
const velocityChange = new THREE.Vector3(), down = new THREE.Vector3();

/** Match by the original cell. Close neighbours, recycled slots and new
 * owners must never inherit another patch's transient displacement. */
export function bindEdges(inside: THREE.SkinnedMesh, mesh?: THREE.SkinnedMesh, edges?: LooseEdge[], struck = -1): void {
  const prev = moving.get(inside);
  moving.delete(inside);
  if (!mesh || !edges?.length) return;
  const { position, normal, aFibre, aTint } = mesh.geometry.attributes;
  const source = new Float32Array(position!.array);
  let restNormals: Float32Array | undefined, gain: Float32Array | undefined;
  const springs: Spring[] = [];
  for (const edge of edges) {
    const old = prev?.springs.find(s => !springs.includes(s) && (edge.cell ? s.cell === edge.cell :
      s.bone === edge.bone && s.normal.dot(edge.normal) > 0.6 && s.centre.distanceToSquared(edge.centre) < 0.00045));
    let fibres: FibreMotion[] | undefined;
    if (edge.spans) {
      if (!edge.spans.length && !edge.hems?.length) continue;
      restNormals ??= new Float32Array(normal!.array);
      fibres = edge.spans.map(span => {
        const before = old?.fibres?.find(f => f.span.key === span.key && (f.span.side === span.side || f.span.side === 0));
        const fibre = new FibreMotion(span, edge.cell!, edge.normal, source, before);
        fibre.neighbourHit = !!before?.neighbourHit || (struck >= 0 && span.neighbour?.slot === struck);
        // A refit can happen between two passes of the same tick. Keep the
        // previous bend on the new mesh without advancing the solver twice.
        if (before) fibre.write(position!, normal!, source, restNormals!);
        return fibre;
      });
    } else {
      gain ??= new Float32Array(position!.count);
      let free = false;
      for (let i = edge.start; i < edge.end; i++) {
        const code = aTint!.getW(i) >> 3, t = aFibre!.getX(i);
        const factor = code === 1 || code === 2 ? 0.65 : code === 3 ? 1 : code >= 4 && code <= 6 ? 0.47 : 0;
        if (factor && t > 0) { gain[i] = factor * t * t; free = true; }
      }
      if (!free && !edge.hems?.length) continue;
    }
    const contacts = fibres && fitContacts(fibres);
    const strips = edge.hems?.map(hem => {
      const oldStrip = old?.strips?.find(s => Math.cos(s.azimuth - hem.azimuth) > 0.91);
      const strip = oldStrip ?? new ClothStrip();
      strip.fit(hem, source, !!oldStrip);
      if (oldStrip) strip.write(position!);
      return strip;
    });
    if (old) {
      if (edge.slot === struck && edge.hits > old.hits) old.impulse = 1;
      springs.push(Object.assign(old, edge, { strips, fibres, contacts }));
    } else {
      springs.push({ ...edge, strips, fibres, contacts, last: new THREE.Vector3(), movement: new THREE.Vector3(),
        basis: new THREE.Matrix3(), turn: new THREE.Matrix3(),
        deflection: new THREE.Vector3(), velocity: new THREE.Vector3(), impulse: +(edge.slot === struck), valid: false });
    }
  }
  if (!springs.length) return;
  (position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  if (restNormals) (normal as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  moving.set(inside, { mesh, gain, source, restNormals, springs, at: prev?.at ?? -1 });
}

export function stepEdges(inside: THREE.SkinnedMesh, now: number): void {
  const state = moving.get(inside);
  if (!state || state.at === now || !state.mesh.visible || !inside.visible) return;
  const gap = now - state.at;
  state.at = now;
  const dt = gap > 0 && gap < 0.12 ? gap : 1 / 60;
  const steps = Math.ceil(dt * 120), h = dt / steps;
  const { source, gain, restNormals } = state;
  const p = state.mesh.geometry.attributes.position!, normals = state.mesh.geometry.attributes.normal!;
  const matrices = inside.skeleton.boneMatrices!;
  let changed = false, bent = false;
  for (const edge of state.springs) {
    if (edge.bone < 0 || edge.bone >= inside.skeleton.bones.length) continue;
    matrix.fromArray(matrices, edge.bone * 16);
    rotation.setFromRotationMatrix(matrix).normalize();
    const c = edge.cell;
    if (c) anchor.set(c.cx, c.cy, c.cz);
    else anchor.copy(edge.centre);
    anchor.applyMatrix4(matrix);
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
    const impulse = edge.impulse > 0;
    edge.impulse = 0;
    velocityChange.subVectors(edge.movement, motion);
    edge.movement.copy(motion);
    if (edge.fibres) {
      // Velocity change at each off-centre point is translation plus the
      // change in the bone's rotating basis applied to its local lever.
      spin.setFromMatrix4(matrix);
      const basis = edge.basis.elements, turn = edge.turn.elements;
      for (let k = 0; k < 9; k++) {
        const value = spin.elements[k]!;
        const rate = reset ? 0 : (value - basis[k]!) / dt;
        spin.elements[k] = reset ? 0 : (turn[k]! - rate) * 0.38;
        turn[k] = rate;
        basis[k] = value;
      }
      rotation.invert();
      down.set(0, -1, 0).applyQuaternion(rotation);
      velocityChange.multiplyScalar(0.38);
      stepFibres(edge.fibres, edge.contacts, edge.normal, rotation, velocityChange, spin, down, reset, impulse, dt);
      for (const fibre of edge.fibres) {
        if (fibre.changed && fibre.write(p, normals, source, restNormals!)) bent = true;
      }
      if (edge.strips) for (const strip of edge.strips) {
        if (strip.step(p, edge.normal, rotation, velocityChange, reset, impulse, dt)) changed = true;
      }
      continue;
    }
    const v = edge.velocity, x = edge.deflection;
    v.addScaledVector(velocityChange, 0.24);
    if (impulse) v.addScaledVector(local.copy(edge.normal).applyQuaternion(rotation), 0.49);
    v.clampLength(0, 1.7);
    for (let j = 0; j < steps; j++) {
      v.addScaledVector(x, -490 * h);
      v.y -= 4.5 * h;
      v.multiplyScalar(1 - 12 * h);
      x.addScaledVector(v, h).clampLength(0, 0.031);
    }
    local.copy(x).applyQuaternion(rotation.invert());
    // Keep an edge from folding all the way through its own attachment.
    local.addScaledVector(edge.normal, Math.max(0, -0.004 - edge.normal.dot(local)));
    for (let i = edge.start; i < edge.end; i++) {
      const k = gain![i]!;
      if (k === 0) continue;
      const a = source[3 * i]! + local.x * k, b = source[3 * i + 1]! + local.y * k, c = source[3 * i + 2]! + local.z * k;
      if (Math.abs(p.getX(i) - a) + Math.abs(p.getY(i) - b) + Math.abs(p.getZ(i) - c) < 0.000035) continue;
      p.setXYZ(i, a, b, c);
      changed = true;
    }
  }
  if (changed || bent) p.needsUpdate = true;
  if (bent) normals.needsUpdate = true;
}

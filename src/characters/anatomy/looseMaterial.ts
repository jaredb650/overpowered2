import * as THREE from 'three';
import { ClothStrip, ROWS, type Hem } from './garment';
import type { DamageCell } from './damageMemory';
import { FibreMotion, fitContacts, stepFibres, type FibreContact, type FibreSpan } from './fibreMotion';
import { FibreSeam, fitSeams } from './fibreSeam';
import { Gore7 } from '../../core/gore7';
import { Gore6 } from '../../core/gore6';
import { Gore4 } from '../../core/gore4';
import { DevFlags } from '../../core/devflags';
import { drynessAt } from './aging';
import { SolidMotion } from './solidMotion';
import type { SolidFit } from './solidShell';
import type { FoldPose } from './settledFolds';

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
  solid?: SolidFit;
}

interface Spring extends LooseEdge {
  strips?: ClothStrip[];
  fibres?: FibreMotion[];
  contacts?: FibreContact[];
  seams?: FibreSeam[];
  volume?: SolidMotion;
  last: THREE.Vector3;
  movement: THREE.Vector3;
  deflection: THREE.Vector3;
  velocity: THREE.Vector3;
  basis: THREE.Matrix3;
  turn: THREE.Matrix3;
  impulse: number;
  valid: boolean;
  carried?: boolean;
}

const moving = new WeakMap<THREE.SkinnedMesh, {
  mesh: THREE.SkinnedMesh;
  source: Float32Array;
  restNormals?: Float32Array;
  gain?: Float32Array;
  springs: Spring[];
  at: number;
  parked: boolean;
  until?: number;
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
      if (!edge.spans.length && !edge.hems?.length && !edge.solid) continue;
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
    const volume = edge.solid && edge.cell && fibres ? new SolidMotion(edge.solid, edge.cell, fibres, old?.volume) : undefined;
    if (volume && old?.volume) volume.write(position!, normal!);
    const contacts = fibres && fitContacts(fibres);
    const seams = Gore7.seams && fibres && edge.cell
      ? fitSeams(edge.cell, fibres, source, struck, old?.fibres, old?.seams) : undefined;
    // Leave the new rest geometry untouched until the first motion step.
    // A same-tick refit must still present an already moving join.
    if (seams) for (const seam of seams) if (seam.started) seam.write(position!, normal!, edge.normal);
    const strips = edge.hems?.map(hem => {
      const oldStrip = old?.strips?.find(s => Math.cos(s.azimuth - hem.azimuth) > 0.91);
      const strip = oldStrip ?? new ClothStrip();
      strip.fit(hem, source, !!oldStrip);
      if (oldStrip) strip.write(position!);
      return strip;
    });
    if (old) {
      if (edge.slot === struck && edge.hits > old.hits) old.impulse = 1;
      springs.push(Object.assign(old, edge, { strips, fibres, contacts, seams, volume }));
    } else {
      springs.push({ ...edge, strips, fibres, contacts, seams, volume, last: new THREE.Vector3(), movement: new THREE.Vector3(),
        basis: new THREE.Matrix3(), turn: new THREE.Matrix3(),
        deflection: new THREE.Vector3(), velocity: new THREE.Vector3(), impulse: +(edge.slot === struck), valid: false });
    }
  }
  if (!springs.length) return;
  (position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  if (restNormals) (normal as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  moving.set(inside, { mesh, gain, source, restNormals, springs, at: prev?.at ?? -1, parked: prev?.parked ?? false });
}

function enabled(): boolean {
  return Gore6.aging && Gore4.tissue && DevFlags.insideCap > 0 && DevFlags.underSkin && DevFlags.tornSurfaces && DevFlags.layeredWounds;
}

function layout(s: Spring): string {
  const fibres = s.fibres!.map(f => f.span.key + ':' + (f.span.side ?? '-') + ':' + f.span.rows);
  return fibres.join('|') + '/' + (s.strips?.map(h => h.azimuth).join('|') ?? '');
}

/** Fold points share 12 KiB at rest. The six possible solid patches
 * add at most 80 free points each, or 5760 bytes. Never hold a mesh,
 * a bone, a cell or a pooled character in a snapshot. */
export function captureEdges(inside: THREE.SkinnedMesh | null, chain?: Uint8Array): FoldPose[] | undefined {
  if (!inside || !enabled()) return;
  const state = moving.get(inside);
  if (!state) return;
  const poses: FoldPose[] = [];
  let room = 2048, chars = 8192;
  for (const s of state.springs) {
    const cell = s.cell;
    if (!cell || !s.fibres || (!s.valid && !s.carried) || (chain && !chain[s.bone])) continue;
    let count = (s.strips?.length ?? 0) * 3 * (ROWS - 1);
    for (const f of s.fibres) count += f.span.rows - (f.span.side === 0 ? 2 : 1);
    if ((!count && !s.volume) || count > room) continue;
    const fit = layout(s);
    if (fit.length > chars) continue;
    chars -= fit.length;
    room -= count;
    const points = new Int16Array(count * (chain ? 6 : 3));
    let at = 0;
    for (const f of s.fibres) at = f.bend(points, at, false, !!chain);
    if (s.strips) for (const h of s.strips) at = h.bend(points, at, false, !!chain);
    const seams = chain && s.seams ? FibreSeam.capture(s.seams, s.fibres) : undefined;
    poses.push({ bone: s.bone, slot: cell.slot, x: cell.cx, y: cell.cy, z: cell.cz, layout: fit, points, seams, solid: s.volume?.capture(!!chain) });
  }
  return poses.length ? poses : undefined;
}

export function restoreEdges(inside: THREE.SkinnedMesh | null, poses?: readonly FoldPose[], live = false): void {
  if (!inside || !poses || !enabled()) return;
  const state = moving.get(inside);
  if (!state) return;
  const p = state.mesh.geometry.attributes.position!, normals = state.mesh.geometry.attributes.normal!;
  for (const s of state.springs) {
    const c = s.cell;
    if (!c || !s.fibres) continue;
    const saved = poses.find(a => a.bone === s.bone && a.slot === c.slot && a.x === c.cx && a.y === c.cy && a.z === c.cz);
    if (!saved) continue;
    // The two layers have independent topologies. A cloth refit need
    // not destroy a matching solid transferred on the same chain.
    if (saved.solid && s.volume?.restore(saved.solid, live)) {
      s.volume.write(p, normals);
      s.carried = true;
      s.impulse = 0;
      p.needsUpdate = normals.needsUpdate = true;
      state.parked = !live;
    }
    if (saved.layout !== layout(s)) continue;
    let at = 0;
    for (const f of s.fibres) {
      at = f.bend(saved.points, at, true, live);
      f.write(p, normals, state.source, state.restNormals!);
    }
    if (s.strips) for (const strip of s.strips) {
      at = strip.bend(saved.points, at, true, live);
      strip.write(p);
    }
    s.seams = live && Gore7.seams && saved.seams ? FibreSeam.restore(saved.seams, s.fibres, c, state.source) : undefined;
    if (s.seams) for (const seam of s.seams) seam.write(p, normals, s.normal);
    s.carried = true;
    s.impulse = 0;
    p.needsUpdate = normals.needsUpdate = true;
    state.parked = !live;
  }
}

/** Let the last bend run out briefly on a visible, still skeleton. After
 * this returns false the skeleton stops calling it. No off-screen catch-up. */
export function settleEdges(inside: THREE.SkinnedMesh | null, now: number): boolean {
  if (!inside || !enabled()) return false;
  const state = moving.get(inside);
  if (!state || state.parked) return false;
  state.until ??= now + 0.55;
  if (now < state.until && now - state.at < 0.12 && state.mesh.visible && inside.visible) {
    stepEdges(inside, now, true);
    return true;
  }
  state.until = undefined;
  state.parked = true;
  for (const s of state.springs) {
    s.movement.setScalar(0);
    s.turn.elements.fill(0);
    s.volume?.park();
    if (s.fibres) for (const f of s.fibres) f.park();
    if (s.strips) for (const strip of s.strips) strip.park();
  }
  return false;
}

export function stepEdges(inside: THREE.SkinnedMesh, now: number, settling = false): void {
  const state = moving.get(inside);
  if (!state || state.at === now || !state.mesh.visible || !inside.visible) return;
  if (!settling) state.until = undefined;
  // The freeze did not move the anchors. A first step after minutes of
  // sleep still measures the displacement since the last visible pose.
  const gap = state.parked && now - state.at > 0.12 ? 1 / 60 : now - state.at;
  state.at = now;
  const dt = gap > 0 && gap < 0.12 ? gap : 1 / 60;
  const steps = Math.ceil(dt * 120), h = dt / steps;
  const { source, gain, restNormals } = state;
  const p = state.mesh.geometry.attributes.position!, normals = state.mesh.geometry.attributes.normal!;
  const matrices = inside.skeleton.boneMatrices!;
  const extras = inside.skeleton.bones.length * 16;
  const age = enabled() && DevFlags.dryFlesh;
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
      // On the first upload establish a fresh basis without playing the
      // old contact or advancing the new owner by a fictitious timestep.
      const carried = edge.carried;
      edge.carried = false;
      if (carried && !impulse) continue;
      state.parked = false;
      const dry = age && c ? drynessAt(matrices, extras, now, c.regions, c.cx, c.cy, c.cz, c.nx, c.ny, c.nz) : 0;
      // A long pause can finish a transient tear. Never replay one on an old, refitted body.
      if (edge.seams && reset && !impulse && !carried && gap >= 0.12 && !edge.fibres.some(f => f.neighbourHit)) edge.seams = undefined;
      stepFibres(edge.fibres, edge.contacts, edge.normal, rotation, velocityChange, spin, down, reset && !carried, impulse, dt, dry, edge.seams, edge.volume);
      if (edge.volume?.changed) {
        edge.volume.write(p, normals);
        bent = true;
      }
      for (const fibre of edge.fibres) {
        if (fibre.changed && fibre.write(p, normals, source, restNormals!)) bent = true;
      }
      if (edge.seams) {
        let keep = 0;
        for (const seam of edge.seams) if (!seam.done) {
          seam.write(p, normals, edge.normal);
          edge.seams[keep++] = seam;
          bent = true;
        }
        if (keep) edge.seams.length = keep;
        else edge.seams = undefined;
      }
      if (edge.strips) for (const strip of edge.strips) {
        if (strip.step(p, edge.normal, rotation, velocityChange, reset && !carried, impulse, dt, dry)) changed = true;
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

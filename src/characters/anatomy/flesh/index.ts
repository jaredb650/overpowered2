/** Puts the solid edges of what is open on a body (gore 13), and keeps them until what is open changes. */
import * as THREE from 'three';
import { Gore13 } from '../../../core/gore13';
import { mulberry32 } from '../../../core/math';
import { FleshField } from './field';
import type { CutLoop } from './trace';
import { FleshBuilder, wallStages } from './walls';

export { FleshField, Layer } from './field';
export type { CutLoop, CutPoint } from './trace';

/** What a body wears for its solid edges, and the lines they were built on. */
export interface FleshFit {
  mesh: THREE.SkinnedMesh | null;
  key: string;
  field: FleshField;
  loops: readonly { layer: number; loop: CutLoop }[];
  /** Goes up at every rebuild, for whatever hangs from the edges. */
  version: number;
  /** World seconds it was last finished. */
  at: number;
  /** An edge still being built, a layer a turn. */
  job?: { b: FleshBuilder; run: Generator<void, void> };
}

export const newFleshFit = (): FleshFit => ({ mesh: null, key: '', field: new FleshField(), loops: [], version: 0, at: -Infinity });

const ids = mulberry32(0x1392fe5);

/** A body or a loose limb whose solid edges are out of date. */
export interface FleshOwner {
  readonly flesh: FleshFit;
  /** Does a part of the work. True once it is done. */
  fitSolidNow(): boolean;
  readonly root: THREE.Object3D;
}
const due = new Set<FleshOwner>();
let working: FleshOwner | undefined;

/** What is open on `o` may have changed. Nine pellets on one frame are one new edge, so the work waits for the frame's end. */
export function fleshDue(o: FleshOwner): void {
  if (Gore13.solid) due.add(o);
}

/**
 * Builds the edges that are out of date, `stages` layers of them a frame, the nearest body first and one body to its end
 * before the next: a grenade in a squad is spread over a few frames. Tells `done` which bodies have new edges.
 */
export function flushFlesh(eye: THREE.Vector3, now: number, stages: number, done: (o: FleshOwner) => void): void {
  // Alone he is done in two or three frames; with others waiting it is a layer a frame, so a squad never costs one.
  for (let left = due.size > 1 ? 1 : stages; due.size && left > 0;) {
    if (!working || !due.has(working)) {
      let best = Infinity;
      working = undefined;
      for (const o of due) {
        // Under a stream of fire his edges are built again ten times a second, not with every round.
        if (now >= o.flesh.at && now - o.flesh.at < 0.1) continue;
        const d = o.root.parent ? o.root.position.distanceToSquared(eye) : 1e9;
        if (d < best || !working) { best = d; working = o; }
      }
    }
    if (!working) return;
    const o: FleshOwner = working, before = o.flesh.version, busy = !!o.flesh.job;
    if (!o.fitSolidNow()) { left--; continue; }
    due.delete(o);
    working = undefined;
    if (o.flesh.version !== before) { left--; o.flesh.at = now; done(o); } else if (busy) left--;
  }
}

/** Everything that is waiting, now: for a still picture, a test, or a body about to be taken apart. */
export function finishFlesh(o: FleshOwner): void {
  while (!o.fitSolidNow()) void 0;
  due.delete(o);
}

/**
 * @param skin The body's surface as it is drawn at its nearest. @param inner What is under it, or null.
 * @param extras Float offset of its extra texels in `data`. @param hidden Bones that have been taken off.
 */
export function fitFlesh(fit: FleshFit, inside: THREE.SkinnedMesh, skin: THREE.BufferGeometry, inner: THREE.BufferGeometry | null, material: THREE.Material | null | undefined,
    data: Float32Array, extras: number, lod: number, hidden?: Uint8Array): boolean {
  if (!Gore13.solid || !material) return true;
  // Far off the skin only paints its holes, but their edges still stand out of his outline.
  if (lod > 2) { if (fit.mesh) fit.mesh.visible = false; return true; }
  const coarse = lod > 1;
  fit.field.load(data, extras);
  let gone = '';
  if (hidden) for (let i = 0; i < hidden.length; i++) if (hidden[i]) gone += `${i},`;
  const key = fit.field.any ? `${fit.field.key}|${gone}|${skin.uuid}|${inner?.uuid}` : '';
  // Built fine it is kept as he walks away. Only a new wound out there is drawn roughly.
  if (coarse && fit.key === `${key}|near`) { if (fit.mesh) fit.mesh.visible = fit.field.any; return true; }
  const made = key && `${key}|${coarse ? 'far' : 'near'}`;
  if (fit.mesh) fit.mesh.visible = fit.field.any;
  if (made === fit.key && !fit.job) return true;
  if (made !== fit.key) {
    fit.key = made;
    const b = new FleshBuilder();
    fit.job = fit.field.any ? { b, run: wallStages(b, skin, inner, fit.field, hidden, coarse) } : undefined;
    // A lone bullet hole is little enough to do at once.
    if (fit.job && !fit.job.run.next().done) return false;
  } else if (fit.job && !fit.job.run.next().done) return false;
  const walls = fit.job?.b;
  fit.job = undefined;
  fit.version++;
  // Three numbers its objects from the game's own random stream: these take theirs elsewhere, so a wound changes no dice.
  const dice = Math.random;
  try {
    Math.random = ids;
    fit.loops = walls?.loops ?? [];
    const geometry = walls?.finish() ?? null;
    if (!geometry) {
      if (fit.mesh) { fit.mesh.geometry.dispose(); fit.mesh.removeFromParent(); fit.mesh = null; }
      return true;
    }
    if (fit.mesh) {
      fit.mesh.geometry.dispose();
      fit.mesh.geometry = geometry;
    } else {
      const mesh = fit.mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = 'solid-flesh';
      // The body's own backing casts the shadow of the hole (backing.ts). A lip's would not be missed.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = inside.renderOrder;
      mesh.bind(inside.skeleton, new THREE.Matrix4());
      Object.defineProperty(mesh, 'boundingSphere', Object.getOwnPropertyDescriptor(inside, 'boundingSphere')!);
    }
    if (inside.parent && fit.mesh.parent !== inside.parent) inside.parent.add(fit.mesh);
    fit.mesh.visible = true;
    return true;
  } finally {
    Math.random = dice;
  }
}

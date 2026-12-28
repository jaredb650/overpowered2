/** Puts the solid edges of what is open on a body (gore 13), and keeps them until what is open changes. */
import * as THREE from 'three';
import { Gore13 } from '../../../core/gore13';
import { mulberry32 } from '../../../core/math';
import { FleshField } from './field';
import type { CutLoop } from './trace';
import { buildWalls } from './walls';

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
}

export const newFleshFit = (): FleshFit => ({ mesh: null, key: '', field: new FleshField(), loops: [], version: 0 });

const ids = mulberry32(0x1392fe5);

/** A body or a loose limb whose solid edges are out of date. */
export interface FleshOwner {
  readonly flesh: FleshFit;
  fitSolidNow(): void;
  readonly root: THREE.Object3D;
}
const due = new Set<FleshOwner>();

/** What is open on `o` may have changed. Nine pellets on one frame are one new edge, so the work waits for the frame's end. */
export function fleshDue(o: FleshOwner): void {
  if (Gore13.solid) due.add(o);
}

/**
 * Builds the edges that are out of date, the nearest first, at most `max` a frame: a grenade in a squad is spread over a
 * few. Tells `done` which bodies have new edges.
 */
export function flushFlesh(eye: THREE.Vector3, max: number, done: (o: FleshOwner) => void): void {
  if (!due.size) return;
  let left = max;
  while (due.size && left > 0) {
    let next: FleshOwner | undefined, best = Infinity;
    for (const o of due) {
      const d = o.root.parent ? o.root.position.distanceToSquared(eye) : 1e9;
      if (d < best || !next) { best = d; next = o; }
    }
    due.delete(next!);
    const before = next!.flesh.version;
    next!.fitSolidNow();
    if (next!.flesh.version === before) continue;
    left--;
    done(next!);
  }
}

/**
 * @param skin The body's surface as it is drawn at its nearest. @param inner What is under it, or null.
 * @param extras Float offset of its extra texels in `data`. @param hidden Bones that have been taken off.
 */
export function fitFlesh(fit: FleshFit, inside: THREE.SkinnedMesh, skin: THREE.BufferGeometry, inner: THREE.BufferGeometry | null, material: THREE.Material | null | undefined,
    data: Float32Array, extras: number, lod: number, hidden?: Uint8Array): void {
  if (!Gore13.solid || !material) return;
  if (lod > 1) { if (fit.mesh) fit.mesh.visible = false; return; }
  fit.field.load(data, extras);
  let gone = '';
  if (hidden) for (let i = 0; i < hidden.length; i++) if (hidden[i]) gone += `${i},`;
  const key = fit.field.any ? `${fit.field.key}|${gone}|${skin.uuid}` : '';
  if (fit.mesh) fit.mesh.visible = fit.field.any;
  if (key === fit.key) return;
  fit.key = key;
  fit.version++;
  // Three numbers its objects from the game's own random stream: these take theirs elsewhere, so a wound changes no dice.
  const dice = Math.random;
  try {
    Math.random = ids;
    const walls = fit.field.any ? buildWalls(skin, inner, fit.field, hidden) : null;
    fit.loops = walls?.loops ?? [];
    const geometry = walls?.finish() ?? null;
    if (!geometry) {
      if (fit.mesh) { fit.mesh.geometry.dispose(); fit.mesh.removeFromParent(); fit.mesh = null; }
      return;
    }
    if (fit.mesh) {
      fit.mesh.geometry.dispose();
      fit.mesh.geometry = geometry;
    } else {
      const mesh = fit.mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = 'solid-flesh';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = inside.renderOrder;
      mesh.bind(inside.skeleton, new THREE.Matrix4());
      Object.defineProperty(mesh, 'boundingSphere', Object.getOwnPropertyDescriptor(inside, 'boundingSphere')!);
    }
    if (fit.mesh.parent !== inside) inside.add(fit.mesh);
  } finally {
    Math.random = dice;
  }
}

/**
 * Draws broken pieces that have come to rest together instead of one by one.
 *
 * A demolished street leaves over a thousand loose meshes, and each one costs a draw call (two with its shadow) for the
 * rest of the match. Pieces at rest are copied into shared pages, one list of pages for each `key` (place, material,
 * shadow). A piece that is hit or thrown again leaves its page at once: its triangles in the page are collapsed to
 * nothing and its own mesh is drawn again, so it can never show twice.
 */
import * as THREE from 'three';

/** Vertices to a page. Bounds the copy when a page grows, and keeps the indices at 16 bits. */
export const WRECK_PAGE_VERTS = 24_000;

interface Slice {
  v: number;
  vCount: number;
  i: number;
  iCount: number;
}

interface Page {
  readonly key: string;
  readonly pieces: Map<THREE.Mesh, Slice>;
  mesh: THREE.Mesh | null;
  /** Vertices of the pieces still in it. */
  verts: number;
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _normal = new THREE.Matrix3();

const vertsOf = (mesh: THREE.Mesh): number => mesh.geometry.getAttribute('position')?.count ?? 0;
const indicesOf = (mesh: THREE.Mesh): number => mesh.geometry.getIndex()?.count ?? vertsOf(mesh);

export class WreckBatches {
  private readonly pages = new Map<string, Page[]>();
  private readonly home = new Map<THREE.Mesh, Page>();

  constructor(private readonly root: THREE.Object3D) {}

  /** Pieces drawn as part of a page. */
  get size(): number {
    return this.home.size;
  }

  get pageCount(): number {
    let n = 0;
    for (const list of this.pages.values()) n += list.length;
    return n;
  }

  has(mesh: THREE.Mesh): boolean {
    return this.home.has(mesh);
  }

  /** Takes over the drawing of `meshes`. They must share a material and shadow setting, and stand still in root space. */
  add(key: string, meshes: readonly THREE.Mesh[]): void {
    let list = this.pages.get(key);
    if (!list) this.pages.set(key, list = []);
    let page = list[list.length - 1];
    let fresh: THREE.Mesh[] = [];
    let verts = page?.verts ?? 0;
    for (const mesh of meshes) {
      if (this.home.has(mesh)) continue;
      const count = vertsOf(mesh);
      if (count === 0) continue;
      if (!page || (verts > 0 && verts + count > WRECK_PAGE_VERTS)) {
        if (page && fresh.length) this.build(page, fresh);
        list.push(page = { key, pieces: new Map(), mesh: null, verts: 0 });
        fresh = [];
        verts = 0;
      }
      fresh.push(mesh);
      this.home.set(mesh, page);
      verts += count;
    }
    if (page && fresh.length) this.build(page, fresh);
    if (list.length === 0) this.pages.delete(key);
  }

  /** Gives a piece back its own mesh. False when it was not in a page. */
  release(mesh: THREE.Mesh): boolean {
    const page = this.home.get(mesh);
    if (!page) return false;
    this.home.delete(mesh);
    const slice = page.pieces.get(mesh)!;
    page.pieces.delete(mesh);
    page.verts -= slice.vCount;
    if (page.pieces.size === 0) this.drop(page);
    else {
      const index = page.mesh!.geometry.getIndex()!;
      (index.array as Uint16Array | Uint32Array).fill(0, slice.i, slice.i + slice.iCount);
      index.addUpdateRange(slice.i, slice.iCount);
      index.needsUpdate = true;
    }
    this.root.add(mesh);
    return true;
  }

  clear(): void {
    for (const list of this.pages.values()) for (const page of list) this.discard(page);
    this.pages.clear();
    this.home.clear();
  }

  private drop(page: Page): void {
    this.discard(page);
    const list = this.pages.get(page.key)!;
    list.splice(list.indexOf(page), 1);
    if (list.length === 0) this.pages.delete(page.key);
  }

  private discard(page: Page): void {
    if (!page.mesh) return;
    this.root.remove(page.mesh);
    page.mesh.geometry.dispose();
    page.mesh = null;
  }

  /** Rewrites a page: what is still in it is moved up over the gaps, then the new pieces are added behind. */
  private build(page: Page, fresh: readonly THREE.Mesh[]): void {
    let verts = page.verts;
    let indices = 0;
    for (const s of page.pieces.values()) indices += s.iCount;
    for (const mesh of fresh) {
      verts += vertsOf(mesh);
      indices += indicesOf(mesh);
    }
    const position = new Float32Array(verts * 3);
    const normal = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    const color = new Uint8Array(verts * 4);
    const index = verts <= 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
    let v = 0;
    let i = 0;

    const old = page.mesh?.geometry;
    if (old) {
      const op = old.getAttribute('position').array as Float32Array;
      const on = old.getAttribute('normal').array as Float32Array;
      const ou = old.getAttribute('uv').array as Float32Array;
      const oc = old.getAttribute('color').array as Uint8Array;
      const oi = old.getIndex()!.array;
      for (const s of page.pieces.values()) {
        const end = s.v + s.vCount;
        position.set(op.subarray(s.v * 3, end * 3), v * 3);
        normal.set(on.subarray(s.v * 3, end * 3), v * 3);
        uv.set(ou.subarray(s.v * 2, end * 2), v * 2);
        color.set(oc.subarray(s.v * 4, end * 4), v * 4);
        const shift = v - s.v;
        for (let k = 0; k < s.iCount; k++) index[i + k] = oi[s.i + k]! + shift;
        s.v = v;
        s.i = i;
        v += s.vCount;
        i += s.iCount;
      }
    }

    for (const mesh of fresh) {
      const g = mesh.geometry;
      const gp = g.getAttribute('position');
      const gn = g.getAttribute('normal');
      const gu = g.getAttribute('uv');
      const gc = g.getAttribute('color');
      const gi = g.getIndex();
      mesh.updateMatrix();
      _normal.getNormalMatrix(mesh.matrix);
      const slice: Slice = { v, vCount: gp.count, i, iCount: gi?.count ?? gp.count };
      for (let k = 0; k < gp.count; k++) {
        const at = v + k;
        _p.fromBufferAttribute(gp, k).applyMatrix4(mesh.matrix).toArray(position, at * 3);
        if (gn) _n.fromBufferAttribute(gn, k).applyMatrix3(_normal).normalize();
        else _n.set(0, 1, 0);
        _n.toArray(normal, at * 3);
        if (gu) {
          uv[at * 2] = gu.getX(k);
          uv[at * 2 + 1] = gu.getY(k);
        }
        // Without a colour of its own a piece is plain white, as in the batches of standing walls.
        color[at * 4] = gc ? Math.round(gc.getX(k) * 255) : 255;
        color[at * 4 + 1] = gc ? Math.round(gc.getY(k) * 255) : 255;
        color[at * 4 + 2] = gc ? Math.round(gc.getZ(k) * 255) : 255;
        color[at * 4 + 3] = gc && gc.itemSize > 3 ? Math.round(gc.getW(k) * 255) : 255;
      }
      for (let k = 0; k < slice.iCount; k++) index[i + k] = (gi ? gi.getX(k) : k) + v;
      page.pieces.set(mesh, slice);
      v += slice.vCount;
      i += slice.iCount;
    }
    page.verts = verts;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    if (page.mesh) {
      old!.dispose();
      page.mesh.geometry = geometry;
    } else {
      const from = fresh[0]!;
      const mesh = page.mesh = new THREE.Mesh(geometry, from.material);
      mesh.name = `wreck-batch:${page.key}`;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = from.castShadow;
      mesh.receiveShadow = from.receiveShadow;
      mesh.userData.staticShadow = from.userData.staticShadow === true;
      this.root.add(mesh);
    }
    for (const mesh of fresh) {
      this.root.remove(mesh);
      // Frees the graphics card's copy only. The piece uploads again if it ever moves.
      mesh.geometry.dispose();
    }
  }
}

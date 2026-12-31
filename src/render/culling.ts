/**
 * What need not be drawn. Two tests, both made on the CPU from a small picture the GPU drew a frame or two ago, and both of them
 * leave the image as it was (docs/notes/render.md, "What is not drawn"):
 *
 *  - `HiddenByWorld`: a thing wholly behind what was already drawn there (a corpse in the next room) is left out of the world pass.
 *  - `AlreadyInShade`: a thing the sun cannot reach, because still geometry stands between, is left out of the moving shadow map.
 *    Whatever it would have shaded lies further along the same light and is in the same shade already, so nothing changes at all.
 *
 * Neither ever waits for the GPU. With no answer yet, everything is drawn.
 */
import * as THREE from 'three';
import { FullscreenPass } from './fullscreen';

/** Pixels of the depth buffer a side of one tile. */
const TILE = 16;
/** Texels of the still shadow map a side of one tile. */
const SHADE_TILE = 16;
/** Metres a thing must be behind the furthest depth in its tiles. Covers what is laid on it (blood, cloth) and rounding. */
const BEHIND = 0.2;
const SHADE_BEHIND = 0.08;
/** Under this depth is the gun in the player's hands (Renderer.ts VIEW_DEPTH_MAX): it hides nothing. */
const VIEWMODEL_DEPTH = 0.02;
/** Tiles a silhouette may slide between the picture and now before the answer is not trusted. */
const MOST_SLIDE = 14;
/** Tiles looked at for one thing. Bigger than that on screen, it is drawn. */
const MOST_TILES = 900;
const RING = 3;
/** Frames the shade's picture is fetched over. */
const STRIPS = 4;
/**
 * Frames from one picture of the depth to the next, where the world hides much and where it hides little. Fetching one stops the page for
 * 0.5 to 1 ms whatever its size and however long it is left to ripen (measured, Chrome on ANGLE), so it has to pay for itself.
 */
const EVERY = 3, SELDOM = 10;
/** Things left out for one picture from which it pays. */
const PAYS = 14;

interface Reading {
  buffer: WebGLBuffer;
  bytes: number;
  sync: WebGLSync | null;
}

/** Copies a small float target into memory without holding the page up for it. */
class Readback {
  private readonly ring: Reading[] = [];
  private readonly waiting: { slot: Reading; done: (gl: WebGL2RenderingContext) => void }[] = [];

  constructor(private readonly gl: WebGL2RenderingContext, private readonly size = RING) {}

  /** Reads the bound framebuffer's corner. False when every buffer is still on its way. */
  start(width: number, height: number, into: () => Uint8Array, done: () => void, from = 0): boolean {
    const { gl } = this;
    let slot = this.ring.find(r => r.sync === null);
    if (!slot) {
      if (this.ring.length >= this.size) return false;
      const buffer = gl.createBuffer();
      if (!buffer) return false;
      this.ring.push(slot = { buffer, bytes: 0, sync: null });
    }
    const bytes = width * height * 4;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
    if (slot.bytes !== bytes) {
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      slot.bytes = bytes;
    }
    gl.readPixels(0, from, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    slot.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!slot.sync) return false;
    const mine = slot;
    this.waiting.push({
      slot, done: g => {
        const out = into();
        g.bindBuffer(g.PIXEL_PACK_BUFFER, mine.buffer);
        g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, out, 0, width * height * 4);
        g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
        done();
      },
    });
    return true;
  }

  /** Takes in what has arrived, newest last. */
  poll(): void {
    const { gl, waiting } = this;
    while (waiting.length > 0) {
      const { slot, done } = waiting[0]!;
      const state = gl.clientWaitSync(slot.sync!, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(slot.sync);
      slot.sync = null;
      waiting.shift();
      if (state !== gl.WAIT_FAILED) done(gl);
    }
  }

  dispose(): void {
    for (const r of this.ring) {
      if (r.sync) this.gl.deleteSync(r.sync);
      this.gl.deleteBuffer(r.buffer);
    }
    this.ring.length = 0;
    this.waiting.length = 0;
  }
}

const byteTarget = (width: number, height: number): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(width, height, {
  format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false,
  minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
});

/** Distances go as sixteen bits of their logarithm, from 8 mm to 4 km: a 4,000th part of the distance a step. Four bytes a tile. */
const LOG_FROM = -7, LOG_RANGE = 19;
/** The step a distance falls in. */
export const stepOf = (metres: number): number => Math.max(0, Math.min(65535, Math.floor((Math.log2(Math.max(metres, 1e-6)) - LOG_FROM) / LOG_RANGE * 65535)));
export const metresOf = (step: number): number => 2 ** (step / 65535 * LOG_RANGE + LOG_FROM);
/** Low byte first, so that the page reads it as a Uint16Array. */
const PACK = /* glsl */ `
vec2 pack16(float v) { float hi = floor(v / 256.0); return vec2(v - hi * 256.0, hi) / 255.0; }`;

/** One picture of the depth: for each tile, how far off the furthest and the nearest thing in it is, in metres along the view. */
export interface DepthTiles {
  /** Furthest (rounded away) and nearest (rounded near) a tile, as `stepOf` counts. */
  data: Uint16Array;
  columns: number;
  rows: number;
  /** World to that frame's eye space. */
  view: THREE.Matrix4;
  eye: THREE.Vector3;
  /** Half the width and height of the view at one metre. */
  tanX: number;
  tanY: number;
  /** Tiles across the used part of the picture, which need not be whole. */
  across: number;
  up: number;
  near: number;
}

/**
 * True when the ball is certainly behind what `tiles` shows, looked at from `eye` now. The picture is a little old: the further the
 * eye has moved since, the wider it is looked at, by how far the nearest silhouette there can have slid across what is behind it.
 */
export function ballHidden(tiles: DepthTiles, x: number, y: number, z: number, radius: number, eye: THREE.Vector3): boolean {
  const e = tiles.view.elements;
  const vz = -(e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
  const front = vz - radius;
  if (!(front > tiles.near + BEHIND)) return false;
  const vx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, vy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
  const back = vz + radius;
  const l = vx - radius, r = vx + radius, b = vy - radius, t = vy + radius;
  const sx = tiles.across * 0.5 / tiles.tanX, sy = tiles.up * 0.5 / tiles.tanY;
  const cx = tiles.across * 0.5, cy = tiles.up * 0.5;
  let x0 = cx + sx * (l < 0 ? l / front : l / back), x1 = cx + sx * (r > 0 ? r / front : r / back);
  let y0 = cy + sy * (b < 0 ? b / front : b / back), y1 = cy + sy * (t > 0 ? t / front : t / back);
  // Any of it outside that picture was not seen, so nothing is known of it.
  if (!(x0 >= 0 && y0 >= 0 && x1 <= tiles.across && y1 <= tiles.up)) return false;
  let i0 = Math.floor(x0), i1 = Math.min(tiles.columns - 1, Math.floor(x1)), j0 = Math.floor(y0), j1 = Math.min(tiles.rows - 1, Math.floor(y1));
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > MOST_TILES) return false;
  const { data, columns } = tiles, limit = stepOf(front - BEHIND);
  let least = 65535;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0, k = (j * columns + i0) * 2; i <= i1; i++, k += 2) {
      if (data[k]! > limit) return false;
      if (data[k + 1]! < least) least = data[k + 1]!;
    }
  }
  const moved = Math.hypot(eye.x - tiles.eye.x, eye.y - tiles.eye.y, eye.z - tiles.eye.z);
  if (moved < 1e-4) return true;
  const slide = Math.ceil(moved * Math.max(sx, sy) * (1 / Math.max(metresOf(least), 0.05) - 1 / vz)) + 1;
  if (slide > MOST_SLIDE) return false;
  i0 -= slide; j0 -= slide; i1 += slide; j1 += slide;
  if (i0 < 0 || j0 < 0 || i1 >= columns || j1 >= tiles.rows || (i1 - i0 + 1) * (j1 - j0 + 1) > MOST_TILES) return false;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0, k = (j * columns + i0) * 2; i <= i1; i++, k += 2) if (data[k]! > limit) return false;
  }
  return true;
}

export class HiddenByWorld {
  private readonly pass: FullscreenPass;
  private readonly read: Readback;
  private target: THREE.WebGLRenderTarget | null = null;
  private seen: DepthTiles | null = null;
  private spare: DepthTiles | null = null;
  private age = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.read = new Readback(renderer.getContext() as WebGL2RenderingContext);
    this.pass = new FullscreenPass(/* glsl */ `
uniform sampler2D tDepth;
uniform vec4 uInfo; // used width, used height, near, far
out vec4 outColor;${PACK}
float stepOf(float d) { return clamp((log2(max(d, 1e-6)) - float(${LOG_FROM})) / ${LOG_RANGE}.0, 0.0, 1.0) * 65535.0; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * ${TILE};
  ivec2 last = ivec2(uInfo.xy) - 1;
  float far = 0.0, near = 1.0;
  for (int y = 0; y < ${TILE}; y++) for (int x = 0; x < ${TILE}; x++) {
    float d = texelFetch(tDepth, min(at + ivec2(x, y), last), 0).r;
    if (d < ${VIEWMODEL_DEPTH}) far = 1.0;
    else { far = max(far, d); near = min(near, d); }
  }
  float n = uInfo.z, f = uInfo.w;
  outColor = vec4(pack16(ceil(stepOf(n * f / max(f - far * (f - n), 1e-6)))), pack16(floor(stepOf(n * f / max(f - near * (f - n), 1e-6)))));
}`, { tDepth: { value: null }, uInfo: { value: new THREE.Vector4() } });
  }

  get ready(): boolean { return this.seen !== null; }

  /** Forget what was seen: a cut to another place. */
  reset(): void { this.seen = null; }

  /** Takes in what the GPU has finished. Once a frame, before anything is tested. */
  poll(): void { this.read.poll(); }

  /** Draws this frame's tiles from the world's depth, for a frame or two from now. */
  capture(renderer: THREE.WebGLRenderer, depth: THREE.Texture, width: number, height: number, camera: THREE.PerspectiveCamera, hid = PAYS): void {
    if (++this.age < (hid >= PAYS ? EVERY : SELDOM) && this.seen !== null) return;
    this.age = 0;
    const columns = Math.ceil(width / TILE), rows = Math.ceil(height / TILE);
    if (!this.target) this.target = byteTarget(columns, rows);
    else if (this.target.width !== columns || this.target.height !== rows) this.target.setSize(columns, rows);
    this.pass.uniforms.tDepth!.value = depth;
    (this.pass.uniforms.uInfo!.value as THREE.Vector4).set(width, height, camera.near, camera.far);
    this.pass.render(renderer, this.target);
    const p = camera.projectionMatrix.elements;
    const shot = {
      columns, rows, view: camera.matrixWorldInverse.clone(), eye: new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld),
      tanX: 1 / p[0]!, tanY: 1 / p[5]!, across: width / TILE, up: height / TILE, near: camera.near,
    };
    const need = columns * rows * 2;
    let data!: Uint16Array;
    this.read.start(columns, rows, () => {
      data = this.spare && this.spare.data.length === need ? this.spare.data : new Uint16Array(need);
      return new Uint8Array(data.buffer);
    }, () => {
      this.spare = this.seen;
      this.seen = { data, ...shot };
    });
  }

  /** Whether the ball is out of sight behind the world, seen from `eye`. */
  test(x: number, y: number, z: number, radius: number, eye: THREE.Vector3): boolean {
    return this.seen !== null && ballHidden(this.seen, x, y, z, radius, eye);
  }

  dispose(): void {
    this.read.dispose();
    this.pass.dispose();
    this.target?.dispose();
  }
}

/** The still shadow map in tiles: how far from the sun the light is stopped everywhere in the tile (0..1 along the light). */
export interface ShadeTiles {
  /** Sixteen bits of it, rounded away from the sun, and two unused bytes. */
  data: Uint16Array;
  size: number;
  /** World to the map: x and y 0..1 across it, z 0..1 along the light. */
  toMap: THREE.Matrix4;
  /** One metre across the map and along the light. */
  across: number;
  along: number;
}

/** True when still geometry stands between the sun and all of the ball. */
export function ballShaded(tiles: ShadeTiles, x: number, y: number, z: number, radius: number): boolean {
  const e = tiles.toMap.elements, n = tiles.size;
  const u = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, v = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
  const w = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
  const r = radius * tiles.across;
  // A tile more each way: the edge of a shadow is soft over a few texels.
  const i0 = Math.floor((u - r) * n) - 1, i1 = Math.floor((u + r) * n) + 1, j0 = Math.floor((v - r) * n) - 1, j1 = Math.floor((v + r) * n) + 1;
  if (!(i0 >= 0 && j0 >= 0 && i1 < n && j1 < n) || (i1 - i0 + 1) * (j1 - j0 + 1) > MOST_TILES) return false;
  const limit = (w - (radius + SHADE_BEHIND) * tiles.along) * 65535;
  for (let j = j0; j <= j1; j++) for (let i = i0, k = (j * n + i0) * 2; i <= i1; i++, k += 2) if (tiles.data[k]! > limit) return false;
  return true;
}

export class AlreadyInShade {
  private readonly pass: FullscreenPass;
  private readonly read: Readback;
  private readonly sampler: WebGLSampler | null;
  private target: THREE.WebGLRenderTarget | null = null;
  private seen: ShadeTiles | null = null;
  /** Counts the still map's drawings: an answer from an older one is dropped. */
  private turn = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.read = new Readback(gl, STRIPS);
    // The map is bound for comparing. A sampler of its own reads the plain depth without touching the texture.
    this.sampler = gl.createSampler();
    if (this.sampler) {
      gl.samplerParameteri(this.sampler, gl.TEXTURE_COMPARE_MODE, gl.NONE);
      gl.samplerParameteri(this.sampler, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.samplerParameteri(this.sampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    this.pass = new FullscreenPass(/* glsl */ `
uniform sampler2D tDepth;
out vec4 outColor;${PACK}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * ${SHADE_TILE};
  float open = 0.0;
  for (int y = 0; y < ${SHADE_TILE}; y++) for (int x = 0; x < ${SHADE_TILE}; x++) open = max(open, texelFetch(tDepth, at + ivec2(x, y), 0).r);
  outColor = vec4(pack16(ceil(open * 65535.0)), 0.0, 1.0);
}`, { tDepth: { value: null } });
  }

  /** The still map was drawn anew: nothing is known until its tiles are back. */
  capture(renderer: THREE.WebGLRenderer, map: THREE.WebGLRenderTarget, camera: THREE.OrthographicCamera, toMap: THREE.Matrix4): void {
    this.seen = null;
    const turn = ++this.turn;
    if (!this.sampler || !map.depthTexture) return;
    const size = Math.floor(map.width / SHADE_TILE);
    if (!this.target) this.target = byteTarget(size, size);
    else if (this.target.width !== size) this.target.setSize(size, size);
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.pass.uniforms.tDepth!.value = map.depthTexture;
    gl.bindSampler(0, this.sampler);
    try {
      this.pass.render(renderer, this.target);
    } finally {
      gl.bindSampler(0, null);
    }
    const tiles = { size, toMap: toMap.clone(), across: 1 / (camera.right - camera.left), along: 1 / (camera.far - camera.near) };
    // Fetched in strips, one a frame: all at once it held a frame up.
    const data = new Uint16Array(size * size * 2), rows = Math.ceil(size / STRIPS);
    this.strips = Array.from({ length: STRIPS }, (_, i) => (): void => {
      const from = i * rows, count = Math.min(rows, size - from);
      if (count <= 0) return;
      this.read.start(size, count, () => new Uint8Array(data.buffer, from * size * 4, count * size * 4), () => {
        if (turn === this.turn && from + count >= size) this.seen = { data, ...tiles };
      }, from);
    });
  }

  /** The strips of the newest map still to be asked for. */
  private strips: (() => void)[] = [];

  poll(renderer: THREE.WebGLRenderer): void {
    this.read.poll();
    if (this.strips.length === 0 || !this.target) return;
    renderer.setRenderTarget(this.target);
    this.strips.shift()!();
  }

  test(x: number, y: number, z: number, radius: number): boolean {
    return this.seen !== null && ballShaded(this.seen, x, y, z, radius);
  }

  dispose(): void {
    this.read.dispose();
    this.pass.dispose();
    this.target?.dispose();
  }
}

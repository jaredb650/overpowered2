/**
 * Persistent world-floor charring & ash map (`ScorchMap`), mirroring `BloodMap`.
 *
 * Wildfire sweeps, burning napalm pools, fuel barrel blasts, and collapsed timber shacks stamp
 * soot (R) and pale ash (G) into a pooled 16-tile 2048×2048 atlas (~64 m × 64 m of floor).
 * Each active tile is drawn as a single quad in the existing `Decals` instanced mesh (`Flag.ScorchFloor = 5`),
 * so hundreds of fire cells and scorched footprints persist across the battlefield at near-zero draw cost.
 */
import * as THREE from 'three';
import { MapTuning, TILE_SPAN, TILES } from './BloodMap';
import { FullscreenPass } from './fullscreen';

export const SCORCH_TILES = TILES;
export const SCORCH_TILE_SPAN = TILE_SPAN;
const MAX_QUEUED_STAMPS = 128;
const STAMP_STRIDE = 7; // x, y, z, radius, strength, ash, seed

/** The scorch tile a floor point belongs to: column, row, and quantized floor level. */
export function scorchTileKey(x: number, y: number, z: number): [number, number, number] {
  return [Math.floor(x / SCORCH_TILE_SPAN), Math.floor(z / SCORCH_TILE_SPAN), Math.round(y / MapTuning.level)];
}

interface ScorchTile {
  ix: number;
  iz: number;
  iy: number;
  used: number;
  live: boolean;
}

export interface ScorchMapHost {
  now(): number;
  tile(i: number, x: number, y: number, z: number, span: number): void;
}

const SCORCH_FRAG = /* glsl */ `
uniform vec4 uQuad;
uniform vec4 uStamp;
in vec2 vUv;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  // Metres from the scorch center along world XZ.
  vec2 d = (vUv - uQuad.xy) * uQuad.zw;
  float r = max(uStamp.x, 0.15);
  float dist = length(d) / r;
  if (dist > 1.35) discard;

  float seed = uStamp.w;
  float ang = atan(d.y, d.x);
  // Organic jagged burn boundary with fine soot breakup.
  float lobe = 0.16 * sin(ang * 3.0 + seed * 6.283)
    + 0.10 * sin(ang * 5.0 - seed * 11.3)
    + 0.06 * cos(ang * 9.0 + seed * 19.7);
  float grain = noise2(d * 2.4 + vec2(seed * 17.0, seed * 29.0)) * 0.55
    + noise2(d * 6.5 - vec2(seed * 9.0, seed * 13.0)) * 0.45;
  float nd = dist + lobe + (grain - 0.5) * 0.28;

  float soot = (1.0 - smoothstep(0.18, 1.02, nd)) * uStamp.y;
  // Ash collects softly toward the inner burnt-out core and feathered rim.
  float ashRing = (1.0 - smoothstep(0.08, 0.82, nd)) * (0.45 + 0.55 * grain);
  float ash = ashRing * uStamp.z;
  if (soot < 0.02 && ash < 0.02) discard;
  outColor = vec4(clamp(soot, 0.0, 1.0), clamp(ash, 0.0, 1.0), 0.0, 1.0);
}
`;

const _clear = new THREE.Color(0, 0, 0);
const _keepClear = new THREE.Color();

export class ScorchMap {
  readonly target: THREE.WebGLRenderTarget;
  private readonly tiles: ScorchTile[] = Array.from({ length: SCORCH_TILES }, () => ({
    ix: 0, iz: 0, iy: 0, used: -1, live: false,
  }));
  private readonly queue = new Float32Array(MAX_QUEUED_STAMPS * STAMP_STRIDE);
  private queued = 0;
  private limit = SCORCH_TILES;
  private seedCounter = 1;
  private readonly pass: FullscreenPass;
  private mipDirty = false;
  private lastMipAt = -1;

  /** Total stamps rendered into floor tiles since last clear. */
  stampedCount = 0;
  /** Tiles evicted via LRU reuse since last clear. */
  evicted = 0;

  constructor(private readonly host: ScorchMapHost) {
    const px = MapTuning.side * MapTuning.tilePx;
    this.target = new THREE.WebGLRenderTarget(px, px, {
      // Only R (soot) and G (ash) are written or sampled; RGFormat halves VRAM and mipmap bandwidth.
      format: THREE.RGFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: 8,
    });
    this.target.texture.name = 'scorchMap';
    this.target.texture.mipmapsAutoUpdate = false;

    this.pass = new FullscreenPass(SCORCH_FRAG, {
      uQuad: { value: new THREE.Vector4() },
      uStamp: { value: new THREE.Vector4() },
    });
    const m = this.pass.material;
    // Retain the darkest soot and heaviest ash stamped at any floor texel.
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.MaxEquation;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneFactor;
  }

  /** Pre-compiles the scorch-stamping shader during boot so the first fire never hitches. */
  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    const keepTarget = renderer.getRenderTarget();
    const pending = this.pass.compile(renderer, this.target);
    renderer.setRenderTarget(keepTarget);
    await pending;
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  get tileLimit(): number {
    return this.limit;
  }

  set tileLimit(count: number) {
    const next = Math.max(0, Math.min(SCORCH_TILES, Math.floor(count)));
    if (next === this.limit) return;
    for (let i = next; i < SCORCH_TILES; i++) {
      const t = this.tiles[i]!;
      if (t.live) this.host.tile(i, 0, 0, 0, 0);
      t.live = false;
      t.used = -1;
    }
    this.limit = next;
    if (next === 0) this.queued = 0;
  }

  get pending(): number {
    return this.queued;
  }

  get liveTiles(): number {
    let n = 0;
    for (const t of this.tiles) if (t.live) n++;
    return n;
  }

  tileAt(i: number): [number, number, number] | null {
    const t = this.tiles[i];
    return t?.live ? [t.ix, t.iz, t.iy] : null;
  }

  /** Queues a floor scorch/ash stamp at (x, y, z) to be rendered during the next `flush()`. */
  stamp(x: number, y: number, z: number, radius: number, strength = 0.85, ash = 0): boolean {
    if (this.limit === 0 || radius <= 0.08) return false;
    if (this.queued >= MAX_QUEUED_STAMPS) return false;
    const o = this.queued++ * STAMP_STRIDE;
    const q = this.queue;
    q[o] = x;
    q[o + 1] = y;
    q[o + 2] = z;
    q[o + 3] = Math.min(12, radius);
    q[o + 4] = Math.max(0, Math.min(1, strength));
    q[o + 5] = Math.max(0, Math.min(1, ash));
    q[o + 6] = ((this.seedCounter++ * 0.61803398875) % 1);
    return true;
  }

  /**
   * `y` is the floor's real height where the stamp landed: the tile's quad is laid there, not at its level's rounded
   * height (`iy * level`). A floor half way between two levels (the Test Range's, at 1 cm) put the quad a centimetre
   * over it, and the decals' depth test threw it away at any shallow angle: the scorch drew nothing (gore overhaul 2, 3a).
   */
  private tileFor(ix: number, iz: number, iy: number, now: number, renderer: THREE.WebGLRenderer, y = iy * MapTuning.level): number {
    let oldest = 0;
    for (let i = 0; i < this.limit; i++) {
      const t = this.tiles[i]!;
      if (t.live && t.ix === ix && t.iz === iz && t.iy === iy) {
        t.used = now;
        return i;
      }
      if (!t.live) oldest = i;
      else if (this.tiles[oldest]!.live && t.used < this.tiles[oldest]!.used) oldest = i;
    }
    const t = this.tiles[oldest]!;
    if (t.live) this.evicted++;
    t.ix = ix;
    t.iz = iz;
    t.iy = iy;
    t.used = now;
    t.live = true;
    const n = MapTuning.tilePx;
    this.wipe(renderer, (oldest % MapTuning.side) * n, Math.floor(oldest / MapTuning.side) * n, n, n);
    this.host.tile(oldest, (ix + 0.5) * SCORCH_TILE_SPAN, y, (iz + 0.5) * SCORCH_TILE_SPAN, SCORCH_TILE_SPAN);
    return oldest;
  }

  private wipe(renderer: THREE.WebGLRenderer, x: number, y: number, w: number, h: number): void {
    this.target.scissorTest = true;
    this.target.scissor.set(x, y, w, h);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(_clear, 0);
    renderer.clear(true, false, false);
  }

  /** Renders queued scorch & ash stamps into the floor atlas. Call once per frame before decals render. */
  flush(renderer: THREE.WebGLRenderer): void {
    if (this.limit === 0) return;
    const now = this.host.now();
    let touched = false;
    if (this.queued > 0) {
      const t = MapTuning;
      const px = t.side * t.tilePx;
      const u = this.pass.uniforms;
      const q = this.queue;
      const keepClear = renderer.getClearColor(_keepClear);
      const keepAlpha = renderer.getClearAlpha();
      const keepTarget = renderer.getRenderTarget();

      for (let n = 0; n < this.queued; n++) {
        const o = n * STAMP_STRIDE;
        const cx = q[o]!, cy = q[o + 1]!, cz = q[o + 2]!;
        const radius = q[o + 3]!, strength = q[o + 4]!, ash = q[o + 5]!, seed = q[o + 6]!;
        const pad = radius * 1.35;
        (u.uStamp!.value as THREE.Vector4).set(radius, strength, ash, seed);
        const iy = Math.round(cy / t.level);
        const minIx = Math.floor((cx - pad) / SCORCH_TILE_SPAN);
        const maxIx = Math.floor((cx + pad) / SCORCH_TILE_SPAN);
        const minIz = Math.floor((cz - pad) / SCORCH_TILE_SPAN);
        const maxIz = Math.floor((cz + pad) / SCORCH_TILE_SPAN);

        for (let ix = minIx; ix <= maxIx; ix++) {
          for (let iz = minIz; iz <= maxIz; iz++) {
            const i = this.tileFor(ix, iz, iy, now, renderer, cy);
            const tx = (i % t.side) * t.tilePx + t.guard;
            const ty = Math.floor(i / t.side) * t.tilePx + t.guard;
            const inner = t.tilePx - 2 * t.guard;
            const x0 = Math.max(0, Math.floor((cx - pad - ix * SCORCH_TILE_SPAN) / t.texel));
            const x1 = Math.min(inner, Math.ceil((cx + pad - ix * SCORCH_TILE_SPAN) / t.texel));
            const z0 = Math.max(0, Math.floor((cz - pad - iz * SCORCH_TILE_SPAN) / t.texel));
            const z1 = Math.min(inner, Math.ceil((cz + pad - iz * SCORCH_TILE_SPAN) / t.texel));
            if (x1 <= x0 || z1 <= z0) continue;

            (u.uQuad!.value as THREE.Vector4).set(
              (tx + (cx - ix * SCORCH_TILE_SPAN) / t.texel) / px,
              (ty + (cz - iz * SCORCH_TILE_SPAN) / t.texel) / px,
              px * t.texel,
              px * t.texel,
            );
            this.target.scissorTest = true;
            this.target.scissor.set(tx + x0, ty + z0, x1 - x0, z1 - z0);
            this.pass.render(renderer, this.target, true);
            touched = true;
          }
        }
        this.stampedCount++;
      }

      this.queued = 0;
      this.target.scissorTest = false;
      renderer.setClearColor(keepClear, keepAlpha);
      renderer.setRenderTarget(keepTarget);
      if (touched) this.mipDirty = true;
    }

    if (this.mipDirty && (this.lastMipAt < 0 || now - this.lastMipAt >= 0.25)) {
      this.mipDirty = false;
      this.lastMipAt = now;
      if (typeof renderer.getContext === 'function' && renderer.properties) {
        const props = renderer.properties.get(this.target.texture) as { __webglTexture?: WebGLTexture } | undefined;
        if (props?.__webglTexture) {
          const gl = renderer.getContext();
          const state = renderer.state as unknown as {
            bindTexture(type: number, texture: WebGLTexture): void;
            unbindTexture(): void;
          };
          state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
          gl.generateMipmap(gl.TEXTURE_2D);
          state.unbindTexture();
        }
      }
    }
  }

  clear(): void {
    for (let i = 0; i < SCORCH_TILES; i++) {
      const t = this.tiles[i]!;
      if (t.live) this.host.tile(i, 0, 0, 0, 0);
      t.live = false;
      t.used = -1;
    }
    this.queued = 0;
    this.stampedCount = 0;
    this.evicted = 0;
    this.mipDirty = false;
    this.lastMipAt = -1;
  }

  dispose(): void {
    this.target.dispose();
    this.pass.dispose();
  }
}
